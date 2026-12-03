// Pauses or resumes one Dexcom connection.
//
// Pausing switches syncing off without removing anything: the connection record
// and the encrypted credentials stay exactly as they were, so resuming picks up
// where it left off without re-entering a password. Because the scheduled pass
// only reads connections whose status is "connected", a paused connection is
// never polled and ingests nothing.
//
// Resume puts the connection back to "connected" and asks for one immediate
// fetch, so readings start arriving without waiting for the next cycle.
//
// An owner may pause or resume their own connection; an admin may do it for any
// connection. Nothing here reads, changes or deletes a glucose reading.

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.61';
import { requestDexcomRefreshIfNeeded } from '../../shared/dexcomShareSync.ts';
import { loadDexcomCredentials } from '../../shared/dexcomCredentials.ts';
import { writeAuditLog } from '../../shared/auditLog.ts';

function firstRow(result: any) {
  return Array.isArray(result) ? result[0] : result?.items?.[0];
}

export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const connectionId = typeof body?.connection_id === 'string' ? body.connection_id : '';
    const action = body?.action === 'pause' || body?.action === 'resume' ? body.action : null;
    if (!connectionId || !action) {
      return Response.json({ error: 'A connection and an action are required.' }, { status: 400 });
    }

    const sr = base44.asServiceRole;
    const connection = firstRow(await sr.entities.DexcomConnection.filter({ id: connectionId }, { limit: 1 }));
    if (!connection) {
      return Response.json({ error: 'That connection could not be found.' }, { status: 404 });
    }

    const owns = connection.created_by_id === user.id;
    if (!owns && user.role !== 'admin') {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (action === 'pause') {
      await sr.entities.DexcomConnection.update(connection.id, {
        status: 'paused',
        last_sync_status: 'paused',
        last_sync_error: null,
      });
      await writeAuditLog(sr, {
        action: 'dexcom_connection_paused',
        affected_user_id: connection.created_by_id,
        metadata: { connection_id: connection.id },
      }).catch(() => {});
      console.log(JSON.stringify({
        diagStage: 'CONNECTION_STATE',
        action: 'pause',
        connectionId: connection.id,
        ownerHash: connection.created_by_id?.slice(0, 8) ?? null,
        byAdmin: !owns,
      }));
      return Response.json({ ok: true, status: 'paused', connection_id: connection.id });
    }

    await sr.entities.DexcomConnection.update(connection.id, {
      status: 'connected',
      last_sync_status: 'resumed',
      last_sync_error: null,
    });

    // One immediate fetch for the caller's own connection. The freshness gate
    // reads the newest reading through the caller's own client, which is exactly
    // this account's data, so an admin resuming someone else's connection leaves
    // the fetch to that account's next scheduled cycle rather than judging its
    // freshness from the admin's own readings.
    let fetchStatus: string | null = null;
    if (owns) {
      try {
        const creds = await loadDexcomCredentials(sr, connection.created_by_id);
        if (creds) {
          const fresh = firstRow(await sr.entities.DexcomConnection.filter({ id: connection.id }, { limit: 1 }));
          const result = await requestDexcomRefreshIfNeeded(
            sr,
            base44,
            fresh || connection,
            creds.username,
            creds.password,
            new Date(),
            'resume',
            true
          );
          fetchStatus = result?.status ?? null;
          const deferred = result?.rate_limited === true || result?.status === 'deferred_rate_limit';
          await sr.entities.DexcomConnection.update(connection.id, {
            last_sync_status: result?.status ?? 'resumed',
            last_sync_error: !deferred && result?.status === 'error' ? (result?.error || 'Unknown error') : null,
            ...(result?.status === 'error' || deferred ? {} : { last_fetched_at: new Date().toISOString() }),
          }).catch(() => {});
        }
      } catch (error: any) {
        // The resume itself already succeeded; a failed first fetch is reported
        // as the next sync's status, never as a failed resume.
        console.error('[setDexcomConnectionState] resume fetch failed', error?.message);
      }
    }

    await writeAuditLog(sr, {
      action: 'dexcom_connection_resumed',
      affected_user_id: connection.created_by_id,
      metadata: { connection_id: connection.id, fetch_status: fetchStatus },
    }).catch(() => {});
    console.log(JSON.stringify({
      diagStage: 'CONNECTION_STATE',
      action: 'resume',
      connectionId: connection.id,
      ownerHash: connection.created_by_id?.slice(0, 8) ?? null,
      byAdmin: !owns,
      fetchStatus,
    }));

    return Response.json({
      ok: true,
      status: 'connected',
      connection_id: connection.id,
      fetch_status: fetchStatus,
    });
  } catch (error: any) {
    console.error('[setDexcomConnectionState]', error?.message);
    return Response.json({ error: 'Unable to update that connection right now.' }, { status: 500 });
  }
}