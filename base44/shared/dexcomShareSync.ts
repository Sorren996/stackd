// Per-connection Dexcom Share sync logic, extracted so the consolidated
// syncDexcomGlucose function can run Share + API V3 in a single pass.
// Identical behavior to the original fetchDexcomShareReadings per-connection loop.

import { qualifySourceReading } from './glucoseQualifier.ts';
import { notifyAfterPersist } from "./notificationIngest.ts";
import { projectAfterPersist } from "./projectionGeneration.ts";
import { upsertReadings } from "./readingPersistence.ts";
import {
  DEXCOM_SHARE_BASE_URL_US,
  DEXCOM_SHARE_APPLICATION_ID_US,
  DEXCOM_SHARE_AUTHENTICATE_ENDPOINT,
  DEXCOM_SHARE_LOGIN_ENDPOINT,
  DEXCOM_SHARE_READINGS_ENDPOINT,
  DEXCOM_SHARE_AUTH_HEADERS,
  DEXCOM_SHARE_READINGS_HEADERS,
  DEXCOM_SHARE_DEFAULT_UUID,
} from "./dexcomShareConfig.ts";

/**
 * A shared read limit ("Rate limit exceeded: entity_list allows 140 requests per
 * 60s") is a request to slow down, not a broken connection. It is deferred to
 * the next cycle instead of being reported as a failed sync.
 */
export function isRateLimitMessage(message: unknown): boolean {
  return /rate.?limit|too many requests|entity_list/i.test(String(message ?? ""));
}

const POLL_MINUTES = 30;
const POLL_MAX_COUNT = 6;
const PROXIMITY_MS = 5 * 60 * 1000;
const DEDUP_WINDOW_MS = 60 * 1000;

// ── Cadence-aware refresh gate ─────────────────────────────
// Dexcom G7 publishes a new reading approximately every 5 minutes.
// We add a propagation grace period to account for the cloud/upload
// delay between the sensor reading and Share availability. The
// reading-age gate skips a network request when the newest cached
// reading is still younger than cadence + grace, because Dexcom
// almost certainly hasn't published (or propagated) the next one yet.
export const DEXCOM_CADENCE_MS = 5 * 60 * 1000;       // 5 min — G7 source cadence
export const PROPAGATION_GRACE_MS = 2 * 60 * 1000;   // 2 min — Share cloud propagation
export const FRESH_THRESHOLD_MS = DEXCOM_CADENCE_MS + PROPAGATION_GRACE_MS; // 7 min

// Short in-flight lock — if a fetch started within this window, assume
// another request is already in progress and join it rather than starting
// a second API call. This is a secondary guard; the frontend singleton
// promise is the primary concurrency control.
const IN_FLIGHT_LOCK_MS = 15 * 1000;

// The fetch itself is claimed on the connection row with a conditional update,
// so the decision is made by the database rather than by a read the caller then
// acts on. Two invocations a few milliseconds apart used to read the same
// last_fetched_at, both pass, and both fetch.
const FETCH_LEASE_MS = 2 * 60 * 1000;

async function claimFetchLease(sr: any, conn: any): Promise<string | null> {
  const token = crypto.randomUUID();
  const now = Date.now();
  const claim = await sr.entities.DexcomConnection.updateMany(
    {
      id: conn.id,
      $or: [
        { fetch_lease_until: { $exists: false } },
        { fetch_lease_until: null },
        { fetch_lease_until: { $lte: now } },
      ],
    },
    { $set: { fetch_lease_token: token, fetch_lease_until: now + FETCH_LEASE_MS } }
  );
  return Number(claim?.updated) === 1 ? token : null;
}

async function releaseFetchLease(sr: any, conn: any, token: string): Promise<void> {
  await sr.entities.DexcomConnection.updateMany(
    { id: conn.id, fetch_lease_token: token },
    { $set: { fetch_lease_token: null, fetch_lease_until: 0 } }
  ).catch(() => {});
}

function parseShareTimestamp(dtString: string): Date | null {
  if (!dtString) return null;
  const match = String(dtString).match(/Date\((\d+)/);
  if (!match) return null;
  const ms = parseInt(match[1], 10);
  if (Number.isNaN(ms)) return null;
  return new Date(ms);
}

function isCleanUuid(value: string): boolean {
  if (!value) return false;
  const v = String(value).replace(/"/g, "").trim();
  return v.length > 0 && v !== DEXCOM_SHARE_DEFAULT_UUID;
}

async function sharePost(endpoint: string, body: any): Promise<any> {
  const res = await fetch(`${DEXCOM_SHARE_BASE_URL_US}${endpoint}`, {
    method: "POST",
    headers: DEXCOM_SHARE_AUTH_HEADERS,
    body: JSON.stringify(body || {}),
  });
  if (!res.ok) {
    let errCode = null;
    let errMsg = null;
    try {
      const errJson = await res.json();
      errCode = errJson.Code || null;
      errMsg = errJson.Message || null;
    } catch {}
    const error = new Error(`Share request failed: ${res.status}`);
    (error as any).shareCode = errCode;
    (error as any).shareMessage = errMsg;
    throw error;
  }
  return await res.json();
}

export async function getShareSessionId(username: string, password: string): Promise<string> {
  const applicationId = DEXCOM_SHARE_APPLICATION_ID_US;
  const accountId = await sharePost(DEXCOM_SHARE_AUTHENTICATE_ENDPOINT, {
    accountName: username,
    password: password,
    applicationId: applicationId,
  });
  if (!isCleanUuid(accountId)) {
    const error = new Error("Share authentication returned invalid account ID");
    (error as any).shareCode = "InvalidAccountId";
    throw error;
  }
  const sessionId = await sharePost(DEXCOM_SHARE_LOGIN_ENDPOINT, {
    accountId: String(accountId).replace(/"/g, ""),
    password: password,
    applicationId: applicationId,
  });
  if (!isCleanUuid(sessionId)) {
    const error = new Error("Share login returned invalid session ID");
    (error as any).shareCode = "InvalidSessionId";
    throw error;
  }
  return String(sessionId).replace(/"/g, "");
}

// Fetch readings from Share with the correct request shape: Accept +
// User-Agent headers only, NO Content-Type, empty body. Some Share servers
// silently return [] when given Content-Type: application/json with a {}
// body — this helper matches the xdrip4ios/FLwatch read-path shape exactly.
async function fetchReadingsOnce(sessionId: string): Promise<Response> {
  const readingsUrl =
    `${DEXCOM_SHARE_BASE_URL_US}${DEXCOM_SHARE_READINGS_ENDPOINT}` +
    `?sessionId=${encodeURIComponent(sessionId)}` +
    `&minutes=${POLL_MINUTES}` +
    `&maxCount=${POLL_MAX_COUNT}`;
  return await fetch(readingsUrl, {
    method: "POST",
    headers: DEXCOM_SHARE_READINGS_HEADERS,
  });
}

export async function syncShareForConnection(
  sr: any,
  conn: any,
  username: string,
  password: string,
  now: Date,
  trigger: string = "scheduled",
  // Accounts that share this Dexcom login. Share is asked once for the primary
  // connection; the same readings are then written for each of these accounts.
  shadowOwnerIds: string[] = []
): Promise<any> {
  const owner = conn.created_by_id;
  const fnStart = Date.now();

  // ── [DIAG] REFRESH START ──────────────────────────────
  console.log(JSON.stringify({
    diagStage: "REFRESH_START",
    trigger,
    function: "syncShareForConnection",
    timestamp: new Date(fnStart).toISOString(),
    ownerHash: owner ? owner.slice(0, 8) : null, // privacy-safe prefix only
    connectionId: conn?.id ?? null,
    hasUsername: !!username,
    hasPassword: !!password,
  }));

  if (!owner) {
    console.log(JSON.stringify({ diagStage: "DATA_PROCESSING", error_code: "DEXCOM_NO_OWNER", message: "No owner on connection" }));
    return { status: "skipped_no_owner" };
  }

  const diag: any = {
    owner,
    api: "dexcom_share",
    region: "US",
    auth_status: null,
    session_valid: false,
    poll_status: null,
    records_returned: 0,
    records_parsed: 0,
    records_ignored_duplicates: 0,
    records_rejected: 0,
    records_inserted: 0,
    latest_glucose_timestamp: null,
    latest_glucose_value: null,
    latest_glucose_trend: null,
    latest_glucose_age: null,
    status: null,
  };

  try {
    // ── [DIAG] DEXCOM REQUEST (auth step) ────────────────
    const authStart = Date.now();
    console.log(JSON.stringify({
      diagStage: "DEXCOM_REQUEST",
      step: "authenticate",
      timestamp: new Date(authStart).toISOString(),
      endpoint: DEXCOM_SHARE_AUTHENTICATE_ENDPOINT,
      method: "POST",
      tokenPresent: false, // Share uses username/password, not a bearer token
    }));

    const sessionId = await getShareSessionId(username, password);
    diag.auth_status = "successful";
    diag.session_valid = true;

    console.log(JSON.stringify({
      diagStage: "DEXCOM_RESPONSE",
      step: "authenticate",
      httpStatus: 200,
      authSucceeded: true,
      sessionRetrieved: true,
      durationMs: Date.now() - authStart,
    }));

    // ── [DIAG] DEXCOM REQUEST (readings step) ───────────
    const pollStart = Date.now();
    console.log(JSON.stringify({
      diagStage: "DEXCOM_REQUEST",
      step: "readings",
      timestamp: new Date(pollStart).toISOString(),
      endpoint: DEXCOM_SHARE_READINGS_ENDPOINT,
      method: "POST",
      tokenPresent: true, // sessionId retrieved from auth step
    }));

    let readingsRes = await fetchReadingsOnce(sessionId);

    // Session expiry retry — if the readings request fails with 500 or 401,
    // the session may have expired between auth and read. Re-authenticate
    // and retry once before surfacing an error. Mirrors FLwatch's
    // DexcomShareProvider.reload() sessionInvalid → re-auth → retry pattern.
    if (readingsRes.status === 500 || readingsRes.status === 401) {
      console.log(JSON.stringify({
        diagStage: "DEXCOM_RESPONSE",
        step: "readings",
        httpStatus: readingsRes.status,
        retrying: "session_expired_reauth",
        message: "Session expired, re-authenticating and retrying once",
      }));
      try {
        const newSessionId = await getShareSessionId(username, password);
        readingsRes = await fetchReadingsOnce(newSessionId);
      } catch (reauthErr: any) {
        console.log(JSON.stringify({
          diagStage: "DEXCOM_RESPONSE",
          step: "readings",
          retrying: "session_expired_reauth",
          reauth_failed: true,
          error: reauthErr?.shareCode || reauthErr?.message,
        }));
      }
    }

    // ── [DIAG] DEXCOM RESPONSE (readings step) ──────────
    const pollDurationMs = Date.now() - pollStart;
    const safeHeaders: any = {};
    try {
      readingsRes.headers.forEach((v, k) => {
        if (/content-type|date|server|cache-control/i.test(k)) safeHeaders[k] = v;
      });
    } catch {}

    if (!readingsRes.ok) {
      let errCode: string | null = null;
      let errMsg: string | null = null;
      let errBody: any = null;
      try {
        const errJson = await readingsRes.json();
        errCode = errJson.Code || null;
        errMsg = errJson.Message || null;
        errBody = { Code: errCode, Message: errMsg };
      } catch {}

      const errorCode =
        readingsRes.status === 429 ? "DEXCOM_RATE_LIMIT"
        : readingsRes.status === 401 || readingsRes.status === 403 ? "DEXCOM_AUTH_ERROR"
        : readingsRes.status === 500 ? "DEXCOM_API_ERROR"
        : "DEXCOM_API_ERROR";

      diag.poll_status = "failed";
      diag.status = readingsRes.status === 500 ? "session_expired" : "readings_request_failed";
      diag.error_detail = (errCode || "").slice(0, 50);

      console.log(JSON.stringify({
        diagStage: "DEXCOM_RESPONSE",
        step: "readings",
        httpStatus: readingsRes.status,
        responseHeaders: safeHeaders,
        responseBody: errBody,
        containedReadings: false,
        readingsCount: 0,
        error_code: errorCode,
        dexcom_error_code: errCode,
        dexcom_error_message: errMsg,
        durationMs: pollDurationMs,
      }));

      return diag;
    }

    const readingsData = await readingsRes.json();
    const records = Array.isArray(readingsData) ? readingsData : [];
    diag.records_returned = records.length;
    diag.poll_status = "successful";

    // Parse newest/oldest timestamps from the raw response
    let newestReadingTs: string | null = null;
    let oldestReadingTs: string | null = null;
    for (const rec of records) {
      const dt = parseShareTimestamp(rec.DT || rec.ST || rec.WT);
      if (!dt) continue;
      const iso = dt.toISOString();
      if (!newestReadingTs || iso > newestReadingTs) newestReadingTs = iso;
      if (!oldestReadingTs || iso < oldestReadingTs) oldestReadingTs = iso;
    }

    console.log(JSON.stringify({
      diagStage: "DEXCOM_RESPONSE",
      step: "readings",
      httpStatus: readingsRes.status,
      responseHeaders: safeHeaders,
      containedReadings: records.length > 0,
      readingsCount: records.length,
      newestReadingTimestamp: newestReadingTs,
      oldestReadingTimestamp: oldestReadingTs,
      durationMs: pollDurationMs,
    }));

    if (!records.length) {
      diag.status = "no_new_records";
      console.log(JSON.stringify({
        diagStage: "DATA_PROCESSING",
        error_code: "DEXCOM_EMPTY_RESPONSE",
        message: "Dexcom returned 0 readings",
      }));
      return diag;
    }

    const lookbackStart = new Date(now.getTime() - (POLL_MINUTES + 10) * 60 * 1000);
    const existing = await sr.entities.GlucoseReading.filter(
      { user_id: owner, recorded_at: { $gte: lookbackStart.toISOString() } },
      "-recorded_at",
      200
    );

    const existingTimes = new Set();
    const manualReadings: any[] = [];
    for (const r of existing) {
      const t = new Date(r.recorded_at).getTime();
      if (Number.isNaN(t)) continue;
      if (r.source === "dexcom" || r.source === "dexcom_share") {
        existingTimes.add(t);
      } else if (r.source === "manual") {
        manualReadings.push({ id: r.id, time: t });
      }
    }

    const toCreate: any[] = [];
    const manualIdsToDelete = new Set();
    let latestTime: number | null = null;
    let latestValue: number | null = null;
    let latestTrend: string | null = null;
    let parseError: string | null = null;

    for (const rec of records) {
      // A LOW or HIGH reading arrives as a word on some paths and as a numeric
      // sentinel on others. Both become the boundary plus its qualifier, so the
      // boundary is stored for continuity but never shown as a measurement.
      const qualified = qualifySourceReading(rec.Value ?? rec.value);
      if (!qualified) {
        diag.records_rejected++;
        continue;
      }
      const value = qualified.value;

      const dt = parseShareTimestamp(rec.DT || rec.ST || rec.WT);
      if (!dt || Number.isNaN(dt.getTime())) {
        diag.records_rejected++;
        if (!parseError) parseError = "One or more readings had an unparseable timestamp";
        continue;
      }
      const ts = dt.getTime();

      let isDuplicate = false;
      for (const existingTs of existingTimes) {
        if (Math.abs(existingTs - ts) < DEDUP_WINDOW_MS) {
          isDuplicate = true;
          break;
        }
      }
      if (isDuplicate) {
        diag.records_ignored_duplicates++;
        continue;
      }
      existingTimes.add(ts);

      for (const manual of manualReadings) {
        if (Math.abs(manual.time - ts) < PROXIMITY_MS) {
          manualIdsToDelete.add(manual.id);
        }
      }

      const trend = rec.Trend || null;

      toCreate.push({
        user_id: owner,
        value,
        value_qualifier: qualified.qualifier,
        recorded_at: dt.toISOString(),
        source: "dexcom_share",
        trend,
      });

      if (!latestTime || ts > latestTime) {
        latestTime = ts;
        latestValue = value;
        latestTrend = trend;
      }

      diag.records_parsed++;
    }

    // ── [DIAG] DATA PROCESSING ──────────────────────────
    const newestIdentified = latestTime != null;
    console.log(JSON.stringify({
      diagStage: "DATA_PROCESSING",
      newestIdentified,
      readingTimestamp: latestTime ? new Date(latestTime).toISOString() : null,
      glucoseValue: latestValue,
      trend: latestTrend,
      consideredNew: toCreate.length > 0,
      alreadyStored: diag.records_ignored_duplicates,
      parseError,
      recordsParsed: diag.records_parsed,
      recordsRejected: diag.records_rejected,
    }));

    if (!newestIdentified) {
      diag.status = "no_new_records";
      console.log(JSON.stringify({
        diagStage: "DATA_PROCESSING",
        error_code: "DEXCOM_RESPONSE_PARSE_ERROR",
        message: parseError || "No valid reading identified from Dexcom response",
      }));
      return diag;
    }

    // ── [DIAG] DATABASE/STORAGE ─────────────────────────
    const dbStart = Date.now();
    let dbWriteOk = false;
    let dbError: string | null = null;
    let insertedIds: any[] = [];

    if (toCreate.length) {
      try {
        // One reading per measured moment: a re-ingested timestamp updates the
        // stored row instead of adding a second one.
        const write = await upsertReadings({ sr, ownerId: owner, rows: toCreate });
        diag.records_inserted = write.inserted;
        diag.records_corrected = write.updated;
        // Everything Share returned that this account already had, counted both
        // by the pre-insert filter and by the insert path itself.
        diag.duplicates_skipped = (diag.records_ignored_duplicates || 0) + (write.skipped || 0);
        diag.inserted_timestamps = write.insertedTimestamps;
        insertedIds = write.insertedIds;
        dbWriteOk = true;
      } catch (dbErr: any) {
        dbError = dbErr?.message || String(dbErr);
        console.log(JSON.stringify({
          diagStage: "DATABASE",
          error_code: "DATABASE_WRITE_ERROR",
          entity: "GlucoseReading",
          error: dbError,
          durationMs: Date.now() - dbStart,
        }));
        if (isRateLimitMessage(dbError)) {
          // Nothing was written and nothing is broken: the next cycle retries.
          diag.status = "deferred_rate_limit";
          diag.rate_limited = true;
          diag.error = null;
          return diag;
        }
        diag.status = "error";
        diag.error = `DATABASE_WRITE_ERROR: ${dbError}`;
        return diag;
      }
    }

    if (manualIdsToDelete.size) {
      try {
        await Promise.all(
          [...manualIdsToDelete].map((id) => sr.entities.GlucoseReading.delete(id))
        );
      } catch (delErr: any) {
        // Non-fatal — log but don't fail the sync
        console.log(JSON.stringify({
          diagStage: "DATABASE",
          warning: "manual_reading_delete_failed",
          error: delErr?.message || String(delErr),
        }));
      }
    }

    console.log(JSON.stringify({
      diagStage: "DATABASE",
      writeSucceeded: dbWriteOk,
      entity: "GlucoseReading",
      recordIds: insertedIds,
      recordsWritten: diag.records_inserted,
      durationMs: Date.now() - dbStart,
    }));

    // No cleanup pass: the identity guard inside upsertReadings already leaves one
    // row per account, per measured moment, per source, and nothing is deleted.

    // ── Notifications run server-side, right after persistence ──────────
    // These readings arrive through bulkCreate, which emits no per-record
    // entity trigger, so the hand-off is made here — inside ingestion, in the
    // same breath as the write. It is awaited (never a fire-and-forget call
    // ingestion's lifetime could cut short) yet fully isolated: a notification
    // failure can never roll back a stored reading. The 5-minute sweep exists
    // only for work that was missed, never as the normal path.
    if (dbWriteOk && diag.records_inserted > 0) {
      const notify = await notifyAfterPersist({ sr, ownerId: owner, readingIds: insertedIds });
      diag.notification_dispatch = notify.dispatched ? "evaluated" : notify.reason;
      if (!notify.dispatched) diag.notification_dispatch_code = notify.code ?? null;

      // Generate the glucose projection server-side right after ingestion and
      // alert evaluation so the forecast is already anchored to this reading
      // before the app is opened. Isolated: never blocks or fails ingestion.
      const anchorTimestamp = latestTime
        ? new Date(latestTime).toISOString()
        : (diag.inserted_timestamps?.[0] ?? null);
      const proj = await projectAfterPersist({ sr, userId: owner, anchorTimestamp }).catch(() => ({
        generated: false,
        skipped: false,
        reason: "projection_error",
      }));
      diag.projection_dispatch = proj.generated ? "generated" : (proj.skipped ? proj.reason : "failed");
    }

    // ── Accounts sharing this Dexcom login ────────────────────────────────
    // Share was asked once for the primary connection. Every other connection
    // pointing at the same login gets the same readings written for its own
    // account, with its own identity guard, its own notifications and its own
    // projection. Nothing is merged and no account's row stands in for another's.
    if (dbWriteOk && toCreate.length && shadowOwnerIds.length) {
      const shadows: any[] = [];
      for (const shadowOwner of shadowOwnerIds) {
        if (!shadowOwner || shadowOwner === owner) continue;
        try {
          const rows = toCreate.map((row) => ({ ...row, user_id: shadowOwner }));
          const write = await upsertReadings({ sr, ownerId: shadowOwner, rows });
          const entry: any = {
            owner: shadowOwner,
            inserted: write.inserted,
            corrected: write.updated,
            skipped: write.skipped,
          };
          if (write.inserted > 0) {
            const notify = await notifyAfterPersist({ sr, ownerId: shadowOwner, readingIds: write.insertedIds });
            entry.notification_dispatch = notify.dispatched ? "evaluated" : notify.reason;
            const anchorTimestamp = latestTime
              ? new Date(latestTime).toISOString()
              : (write.insertedTimestamps?.[0] ?? null);
            const proj = await projectAfterPersist({ sr, userId: shadowOwner, anchorTimestamp }).catch(() => ({
              generated: false,
              skipped: false,
              reason: "projection_error",
            }));
            entry.projection_dispatch = proj.generated ? "generated" : (proj.skipped ? proj.reason : "failed");
          }
          shadows.push(entry);
        } catch (shadowErr: any) {
          // One account's failure never affects the others or the primary.
          shadows.push({
            owner: shadowOwner,
            inserted: 0,
            error: String(shadowErr?.message || shadowErr).slice(0, 160),
          });
        }
      }
      diag.shared_username_owners = shadows;
    }

    if (latestTime) {
      diag.latest_glucose_timestamp = new Date(latestTime).toISOString();
      diag.latest_glucose_value = latestValue;
      diag.latest_glucose_trend = latestTrend;
      diag.latest_glucose_age = Math.round((now.getTime() - latestTime) / 60000) + "m";
      // Time from the Dexcom reading timestamp → Stackd receiving it.
      // This isolates Dexcom Share publication/propagation latency from
      // Stackd's own processing/persistence delay.
      diag.reading_to_receipt_ms = Date.now() - latestTime;
    }

    diag.received_at = new Date().toISOString();
    diag.status = toCreate.length > 0 ? "synced" : "no_new_records";

    // ── [DIAG] FUNCTION RESPONSE ─────────────────────────
    console.log(JSON.stringify({
      diagStage: "FUNCTION_RESPONSE",
      status: diag.status,
      records_inserted: diag.records_inserted,
      duplicates_skipped: diag.duplicates_skipped ?? 0,
      duplicates_removed: diag.duplicates_removed ?? 0,
      latest_glucose_timestamp: diag.latest_glucose_timestamp,
      latest_glucose_value: diag.latest_glucose_value,
      reading_to_receipt_ms: diag.reading_to_receipt_ms,
      received_at: diag.received_at,
      totalDurationMs: Date.now() - fnStart,
    }));

    return diag;
  } catch (error: any) {
    // A shared read limit is a "slow down", not a failed sync: defer it to the
    // next cycle without marking anything as broken.
    if (!error.shareCode && isRateLimitMessage(error?.message)) {
      diag.status = "deferred_rate_limit";
      diag.auth_status = "transient_rate_limit";
      diag.rate_limited = true;
      diag.error = null;
      console.log(JSON.stringify({
        diagStage: "FUNCTION_RESPONSE",
        status: diag.status,
        deferred: true,
        totalDurationMs: Date.now() - fnStart,
      }));
      return diag;
    }
    diag.status = "error";
    // Only Share API errors (those carrying a shareCode from Dexcom) are
    // credential/auth failures. Plain errors — database timeouts, network
    // blips, platform hiccups — are transient and must NOT disconnect the
    // account, so the next sync can simply try again.
    if (error.shareCode === "AccountPasswordInvalid") {
      diag.auth_status = "failed_invalid_credentials";
    } else if (error.shareCode) {
      diag.auth_status = "failed";
    } else {
      diag.auth_status = "transient_error";
    }
    diag.error = error.shareCode || error.message;

    const errorCode =
      error.shareCode === "AccountPasswordInvalid" ? "DEXCOM_AUTH_ERROR"
      : error.shareCode ? "DEXCOM_API_ERROR"
      : "UNKNOWN_ERROR";

    console.log(JSON.stringify({
      diagStage: "FUNCTION_RESPONSE",
      error_code: errorCode,
      shareCode: error.shareCode || null,
      message: error.message,
      totalDurationMs: Date.now() - fnStart,
    }));

    return diag;
  }
}

// ── Centralized refresh gate ──────────────────────────────────
//
// requestDexcomRefreshIfNeeded is the single entry point for deciding
// whether to hit the Dexcom Share API. It uses the actual reading
// timestamp (not the last API request time) to determine freshness.
//
// Decision flow:
//   1. In-flight lock: if a fetch started < IN_FLIGHT_LOCK_MS ago, skip.
//   2. Reading-age gate: if the newest cached reading is younger than
//      FRESH_THRESHOLD_MS (cadence + grace), skip — Dexcom hasn't
//      published/propagated the next reading yet.
//   3. Otherwise (or if force): perform the Share fetch via
//      syncShareForConnection.
//
// `base44User` is the user-context client (for RLS-scoped reads of the
// latest reading). `sr` is the service-role client (for writes).

export async function requestDexcomRefreshIfNeeded(
  sr: any,
  base44User: any,
  conn: any,
  username: string,
  password: string,
  now: Date,
  trigger: string = "scheduled",
  force: boolean = false,
  // Other accounts pointing at this same Dexcom login; they receive the same
  // readings from this one fetch, each written for its own account.
  shadowOwnerIds: string[] = []
): Promise<any> {
  const owner = conn.created_by_id;
  const gateStart = Date.now();

  // ── [DIAG] GATE ENTRY ─────────────────────────────────
  console.log(JSON.stringify({
    diagStage: "GATE_ENTRY",
    trigger,
    force,
    function: "requestDexcomRefreshIfNeeded",
    timestamp: new Date(gateStart).toISOString(),
    ownerHash: owner ? owner.slice(0, 8) : null,
    connectionId: conn?.id ?? null,
  }));

  if (!owner) {
    return {
      status: "skipped_no_owner",
      trigger,
      force,
      source_check_success: false,
      source_checked_at: null,
      no_new_reading: false,
      latest_source_measurement_at: null,
      verification: "pending",
    };
  }

  // 1. Load the newest cached reading for this user.
  let newestReading: any = null;
  let newestReadingTs: number | null = null;
  let readingAgeMs: number | null = null;

  try {
    const latest = await base44User.entities.GlucoseReading.list("-recorded_at", 1);
    newestReading = latest?.[0] ?? null;
    if (newestReading?.recorded_at) {
      const ts = new Date(newestReading.recorded_at).getTime();
      if (Number.isFinite(ts)) {
        newestReadingTs = ts;
        readingAgeMs = now.getTime() - ts;
      }
    }
  } catch (readErr: any) {
    console.log(JSON.stringify({
      diagStage: "GATE_ENTRY",
      warning: "latest_reading_query_failed",
      error: readErr?.message || String(readErr),
    }));
  }

  // 2. In-flight lock — a fetch that started very recently is likely
  //    still in progress (scheduled sync + on-demand poll colliding).
  //    Skip unless forced.
  const lastFetchedAt = conn.last_fetched_at
    ? new Date(conn.last_fetched_at).getTime()
    : null;
  const inFlightWindow = lastFetchedAt !== null && Number.isFinite(lastFetchedAt)
    ? now.getTime() - lastFetchedAt < IN_FLIGHT_LOCK_MS
    : false;

  if (!force && inFlightWindow) {
    const result = {
      status: "skipped_in_flight",
      skipped: true,
      reason: "in_flight_lock",
      // A skipped request never asked the source, so it proves nothing about
      // freshness either way — pending, never "no new readings".
      source_check_success: false,
      source_checked_at: null,
      no_new_reading: false,
      latest_source_measurement_at: null,
      verification: "pending",
      trigger,
      force,
      last_fetched_at: conn.last_fetched_at,
      in_flight_lock_ms: IN_FLIGHT_LOCK_MS,
      reading_age_ms: readingAgeMs,
      reading_age_minutes: readingAgeMs != null ? Math.round(readingAgeMs / 60000) : null,
      latest_glucose_timestamp: newestReadingTs ? new Date(newestReadingTs).toISOString() : null,
      latest_glucose_value: newestReading?.value ?? null,
      latest_glucose_trend: newestReading?.trend ?? null,
      totalDurationMs: Date.now() - gateStart,
    };
    console.log(JSON.stringify({
      diagStage: "GATE_DECISION",
      decision: "skip_in_flight",
      trigger,
      force,
      reading_age_ms: readingAgeMs,
    }));
    return result;
  }

  // 3. Reading-age gate — if the newest reading is still within the
  //    expected cadence + propagation grace, use cached data.
  const isFresh = readingAgeMs != null && readingAgeMs < FRESH_THRESHOLD_MS;

  if (!force && isFresh) {
    const result = {
      status: "skipped_fresh_cache",
      skipped: true,
      reason: "reading_age_below_threshold",
      // Returning a fresh cached row is not a source check: the UI must not
      // treat it as one.
      source_check_success: false,
      source_checked_at: null,
      no_new_reading: false,
      latest_source_measurement_at: null,
      verification: "pending",
      trigger,
      force,
      reading_age_ms: readingAgeMs,
      reading_age_minutes: Math.round(readingAgeMs! / 60000),
      fresh_threshold_ms: FRESH_THRESHOLD_MS,
      fresh_threshold_minutes: Math.round(FRESH_THRESHOLD_MS / 60000),
      latest_glucose_timestamp: newestReadingTs ? new Date(newestReadingTs).toISOString() : null,
      latest_glucose_value: newestReading?.value ?? null,
      latest_glucose_trend: newestReading?.trend ?? null,
      totalDurationMs: Date.now() - gateStart,
    };
    console.log(JSON.stringify({
      diagStage: "GATE_DECISION",
      decision: "skip_fresh_cache",
      trigger,
      force,
      reading_age_ms: readingAgeMs,
      fresh_threshold_ms: FRESH_THRESHOLD_MS,
    }));
    return result;
  }

  // 4. Reading is stale (or forced) — proceed with the Share API call.
  console.log(JSON.stringify({
    diagStage: "GATE_DECISION",
    decision: "fetch",
    trigger,
    force,
    reading_age_ms: readingAgeMs,
    reading_age_minutes: readingAgeMs != null ? Math.round(readingAgeMs / 60000) : null,
    fresh_threshold_ms: FRESH_THRESHOLD_MS,
  }));

  // Claim this connection's fetch before asking Dexcom. The conditional update
  // is the only decision that matters: a caller that loses it never fetches.
  const leaseToken = await claimFetchLease(sr, conn);
  if (!leaseToken) {
    const result = {
      status: "skipped_in_flight",
      skipped: true,
      reason: "in_flight_lock",
      source_check_success: false,
      source_checked_at: null,
      no_new_reading: false,
      latest_source_measurement_at: null,
      verification: "pending",
      trigger,
      force,
      reading_age_ms: readingAgeMs,
      reading_age_minutes: readingAgeMs != null ? Math.round(readingAgeMs / 60000) : null,
      latest_glucose_timestamp: newestReadingTs ? new Date(newestReadingTs).toISOString() : null,
      latest_glucose_value: newestReading?.value ?? null,
      latest_glucose_trend: newestReading?.trend ?? null,
      totalDurationMs: Date.now() - gateStart,
    };
    console.log(JSON.stringify({
      diagStage: "GATE_DECISION",
      decision: "skip_in_flight",
      lock: "connection_fetch_lease",
      trigger,
      force,
    }));
    return result;
  }

  let diag: any;
  try {
    diag = await syncShareForConnection(sr, conn, username, password, now, trigger, shadowOwnerIds);
  } finally {
    // Released as soon as the fetch is over: the lease exists to stop a second
    // concurrent fetch, not to hold the connection for the rest of the pass.
    await releaseFetchLease(sr, conn, leaseToken);
  }

  // 5. Enrich diagnostics with gate context.
  diag.gate = {
    force,
    reading_age_before_ms: readingAgeMs,
    reading_age_before_minutes: readingAgeMs != null ? Math.round(readingAgeMs / 60000) : null,
    fresh_threshold_ms: FRESH_THRESHOLD_MS,
    had_cached_reading: newestReadingTs != null,
    skipped: false,
  };

  // ── Source-check metadata ────────────────────────────
  // The gate has just asked Dexcom. Only the two statuses the sync loop can
  // reach after a completed upstream read prove anything; everything else is
  // reported as unverified so no caller can present a cached row as a current
  // check. Captured BEFORE the cached-row backfill below, so a backfilled
  // timestamp is never attributed to the source.
  {
    const sourceStatus = diag.status;
    const sourceAnswered = sourceStatus === "synced" || sourceStatus === "no_new_records";
    const insertedCount = diag.records_inserted || 0;
    diag.source_check_success = sourceAnswered;
    diag.source_checked_at = sourceAnswered ? new Date().toISOString() : null;
    diag.no_new_reading = sourceAnswered && insertedCount === 0;
    diag.latest_source_measurement_at = sourceAnswered
      ? diag.latest_glucose_timestamp ?? null
      : null;
    diag.verification = !sourceAnswered
      ? "source_error"
      : diag.no_new_reading
        ? "confirmed_no_new"
        : "new_reading";
  }

  // 6. Preserve cached reading info when the sync returned no new records.
  //    syncShareForConnection only sets latest_glucose_* when it inserts
  //    new readings. When Share returns the same readings we already have
  //    (no_new_records), the UI still needs the cached reading's value and
  //    timestamp so it can display the current glucose without a separate
  //    query.
  if (!diag.latest_glucose_timestamp && newestReadingTs != null) {
    diag.latest_glucose_timestamp = new Date(newestReadingTs).toISOString();
    diag.latest_glucose_value = newestReading?.value ?? null;
    diag.latest_glucose_trend = newestReading?.trend ?? null;
    diag.latest_glucose_age = readingAgeMs != null
      ? Math.round(readingAgeMs / 60000) + "m"
      : null;
  }

  return diag;
}