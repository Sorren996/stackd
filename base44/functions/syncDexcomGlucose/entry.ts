// Consolidated Dexcom Share Glucose Sync — scheduled pass.
//
// One Dexcom login is polled once per cycle, however many connections point at
// it. Connections are grouped by Dexcom username before anything is fetched, so
// Share sees a single login and a single fetch; the readings from that one fetch
// are then written for each connection's own account, with its own identity
// guard, notifications and projection.
//
// Each group is run through the centralized reading-age gate
// (requestDexcomRefreshIfNeeded), which skips groups whose newest cached reading
// is still within the expected Dexcom G7 cadence + propagation grace.
//
// Only connections whose status is "connected" are read, so a paused connection
// is never polled and ingests nothing.
//
// After syncing, runs DailySummary updates for any days that received new
// readings.

// Pinned to the version the notification engine is exercised under: ingestion
// now calls that engine in-process, so every caller must share one SDK version.
import { createClientFromRequest } from "npm:@base44/sdk@0.8.61";
import { requestDexcomRefreshIfNeeded, isRateLimitMessage } from "../../shared/dexcomShareSync.ts";
import { followShareReadings } from "../../shared/nearRealtimeFollowThrough.ts";
import { dayKeyFromTimezone, recomputeDailySummary } from "../../shared/dailySummary.ts";
import { loadDexcomCredentials } from "../../shared/dexcomCredentials.ts";
import { writeAuditLog } from "../../shared/auditLog.ts";

/**
 * Day summaries for the days that received readings, plus the projection
 * staleness check, for one account. Non-fatal by design: neither can undo a
 * stored reading.
 */
async function refreshDaysAfterInsert(sr: any, owner: string, timestamps: string[], inserted: number) {
  try {
    const settings = await sr.entities.UserSettings.filter({ created_by_id: owner }, "-created_date", 1);
    const s: any = settings[0];
    const timezone = s?.timezone || "UTC";
    const targetLow = Number.isFinite(s?.target_range_low) ? s.target_range_low : 70;
    const targetHigh = Number.isFinite(s?.target_range_high) ? s.target_range_high : 180;

    const affectedDates = new Set<string>();
    for (const ts of (timestamps || [])) {
      const dk = dayKeyFromTimezone(ts, timezone);
      if (dk) affectedDates.add(dk);
    }
    for (const dateStr of affectedDates) {
      await recomputeDailySummary(sr, owner, dateStr, timezone, targetLow, targetHigh, true);
    }
  } catch {
    // DailySummary failure is non-fatal
  }

  // Scheduled staleness check: if readings are flowing but no projection has
  // been generated in the last 15 min, log a DiagnosticReport so the outage is
  // visible. This catches the silent-failure pattern that caused the Oct 10-17
  // outage where the re-anchor workflow stopped triggering but readings kept
  // syncing. Runs on every scheduled sync (every 5 min).
  try {
    const recentProj = await sr.entities.GlucoseProjection.filter(
      { user_id: owner }, "-generated_at", 1
    );
    const lastProjTime = recentProj[0] ? new Date(recentProj[0].generated_at).getTime() : 0;
    const staleMin = Math.round((Date.now() - lastProjTime) / 60000);
    if (staleMin > 15) {
      await sr.entities.DiagnosticReport.create({
        topic: `Projection stale — readings flowing but no projection for ${staleMin} min`,
        report_text: `User ${owner.slice(0, 8)}… has readings flowing (last sync inserted ${inserted} records) but no projection generated since ${lastProjTime ? new Date(lastProjTime).toISOString() : "never"}. The re-anchor workflow may not be triggering. This is the silent-failure pattern that caused the Oct 10-17 outage.`,
        report_date: new Date().toISOString(),
        item_count: 1,
      });
    }
  } catch { /* staleness check is non-fatal */ }
}

export default async function (req: Request): Promise<Response> {
  const fnStart = Date.now();
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user || user.role !== "admin") {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    const sr = base44.asServiceRole;

    console.log(JSON.stringify({
      diagStage: "REFRESH_START",
      trigger: "scheduled",
      function: "syncDexcomGlucose",
      timestamp: new Date(fnStart).toISOString(),
      userHash: user?.id ? user.id.slice(0, 8) : null,
    }));

    const connections = await sr.entities.DexcomConnection.filter({ status: "connected" });

    if (!connections.length) {
      console.log(JSON.stringify({
        diagStage: "FUNCTION_RESPONSE",
        trigger: "scheduled",
        httpStatus: 200,
        status: "skipped",
        reason: "no_connected_dexcom_accounts",
        totalDurationMs: Date.now() - fnStart,
      }));
      return Response.json({ skipped: "no_connected_dexcom_accounts" });
    }

    const now = new Date();
    const results: any[] = [];

    // ── One poll set per Dexcom login ─────────────────────────────────────
    // Grouping happens before any fetch: the first connection for a login is
    // the one that asks Share, and every other connection on that login becomes
    // a shadow owner that receives the same readings for its own account.
    const pollGroups: any[] = [];
    const groupByUsername = new Map<string, any>();
    for (const conn of connections) {
      const owner = conn.created_by_id;
      if (!owner) {
        results.push({ owner, status: "skipped_no_owner" });
        continue;
      }

      let creds: any = null;
      try {
        // Decrypt credentials transiently in memory — only for this Dexcom call.
        creds = await loadDexcomCredentials(sr, owner);
      } catch (error: any) {
        results.push({ owner, status: isRateLimitMessage(error?.message) ? "deferred_rate_limit" : "skipped_credentials_unreadable" });
        continue;
      }
      if (!creds) {
        results.push({ owner, status: "skipped_no_share_credentials" });
        continue;
      }

      const key = String(creds.username || "").trim().toLowerCase();
      const existing = groupByUsername.get(key);
      if (existing) {
        existing.shadowOwnerIds.push(owner);
        continue;
      }
      const group = {
        username: creds.username,
        password: creds.password,
        primary: conn,
        shadowOwnerIds: [] as string[],
      };
      groupByUsername.set(key, group);
      pollGroups.push(group);
    }

    for (const group of pollGroups) {
      const conn = group.primary;
      const owner = conn.created_by_id;

      try {
        // The scheduled pass always force-fetches. The 5-min workflow
        // cadence is already conservative enough to protect the Share API;
        // the reading-age gate only needs to guard the frontend's 60s poll.
        // Forcing guarantees every scheduled run pulls whatever Share has,
        // cutting worst-case ingestion delay from ~12 min to ~5 min.
        const result = await requestDexcomRefreshIfNeeded(
          sr,
          base44,
          conn,
          group.username,
          group.password,
          now,
          "scheduled",
          true,
          group.shadowOwnerIds
        );

        results.push(result);

        const rateLimited = result?.rate_limited === true || result?.status === "deferred_rate_limit";

        // Update connection sync health.
        const statusPatch: any = {
          last_sync_status: result.status,
          last_sync_error: !rateLimited && result.status === "error" ? (result.error || "Unknown error") : null,
        };

        if (rateLimited) {
          // A shared read limit is not a broken connection: nothing is marked as
          // failed, no fetch time is stamped, and the next cycle tries again.
          statusPatch.status = "connected";
        } else if (result.status === "error" && (result.auth_status === "failed_invalid_credentials" || result.auth_status === "failed")) {
          statusPatch.status = "error";
        } else if (result.status !== "error") {
          statusPatch.status = "connected";
          // Stamp last_fetched_at on every attempt so it serves as the
          // in-flight lock for concurrent calls.
          statusPatch.last_fetched_at = now.toISOString();
        }

        await sr.entities.DexcomConnection.update(conn.id, statusPatch).catch(() => {});

        // Every sibling connection shared this one fetch and still received its
        // own readings for its own account.
        for (const shadow of (result.shared_username_owners || [])) {
          const shadowConn = connections.find((c: any) => c.created_by_id === shadow.owner);
          if (shadowConn) {
            await sr.entities.DexcomConnection.update(shadowConn.id, {
              last_sync_status: shadow.error ? "error" : "shared_username_synced",
              last_sync_error: shadow.error || null,
              ...(shadow.error ? {} : { last_fetched_at: now.toISOString() }),
            }).catch(() => {});
          }
          results.push({
            owner: shadow.owner,
            status: shadow.error ? "error" : "shared_username_synced",
            records_inserted: shadow.inserted || 0,
            duplicates_skipped: shadow.skipped || 0,
          });
          if ((shadow.inserted || 0) > 0) {
            await refreshDaysAfterInsert(sr, shadow.owner, result.inserted_timestamps || [], shadow.inserted);
          }
        }

        // DailySummary updates for new readings.
        if (result.records_inserted > 0) {
          await refreshDaysAfterInsert(sr, owner, result.inserted_timestamps || [], result.records_inserted);
        }
      } catch (error: any) {
        const message = error?.message || String(error);
        const rateLimited = isRateLimitMessage(message);
        results.push({ owner, status: rateLimited ? "deferred_rate_limit" : "error", error: message });
        await sr.entities.DexcomConnection.update(conn.id, {
          last_sync_status: rateLimited ? "deferred_rate_limit" : "error",
          last_sync_error: rateLimited ? null : message,
        }).catch(() => {});
      }
    }

    const counts: Record<string, number> = {};
    for (const r of results) counts[r?.status || "unknown"] = (counts[r?.status || "unknown"] || 0) + 1;
    await writeAuditLog(sr, {
      action: "batch_dexcom_sync_run",
      metadata: { connections: connections.length, dexcom_logins: pollGroups.length, ...counts },
    });

    // The scheduler's floor is five minutes; a reading can be published at any
    // second inside that window. This keeps asking Share for anything new for
    // the rest of the request's budget, so a reading is discovered — and
    // notified by ingestion itself — within one poll of existing. The poll set
    // is the grouped one, so a shared login is still asked once per poll.
    const followThrough = await followShareReadings({ sr, base44, pollGroups, fnStart });

    return Response.json({
      processed: connections.length,
      dexcom_logins: pollGroups.length,
      results: results.map((r) => ({
        status: r?.status,
        records_inserted: r?.records_inserted || 0,
        duplicates_skipped: r?.duplicates_skipped || 0,
        duplicates_removed: r?.duplicates_removed || 0,
      })),
      follow_through: followThrough,
    });
  } catch (error: any) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}