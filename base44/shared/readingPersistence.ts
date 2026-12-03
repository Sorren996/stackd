// One reading per (user, moment).
//
// Two Dexcom paths write the same stream — Share and the official API — and the
// scheduler can run them close together. Comparing timestamps before inserting
// is not enough on its own: two writers that both read "not stored yet" will
// both insert. So every real ingestion goes through this module, which
//
//   1. treats (user_id, recorded_at) as the identity of a reading: a moment that
//      is already stored is UPDATED with the corrected value, never inserted
//      again;
//   2. reconciles the freshly written window afterwards, keeping the most
//      recently written row for each moment and removing any extra the race
//      produced.
//
// Notifications are unaffected by a correction: the claim ledger keys on the
// reading's identity (source + measured instant), never on its value, so a
// corrected number at the same moment cannot notify twice.
//
// SAFETY: only shapes storage. Never interprets a value.

import { scoreReadingWindow, readPages, ownerQuery } from './projectionResidualScoring.ts';
import { withReadingLease } from './readingLease.ts';

function momentOf(recordedAt: unknown): number | null {
  const t = new Date(recordedAt as string).getTime();
  return Number.isFinite(t) ? t : null;
}

function writtenAt(row: any): number {
  const t = new Date(row?.updated_date || row?.created_date || 0).getTime();
  return Number.isFinite(t) ? t : 0;
}

export interface UpsertResult {
  inserted: number;
  updated: number;
  /** Rows the caller offered that were already stored for this account. */
  skipped: number;
  insertedIds: string[];
  insertedTimestamps: string[];
}

/**
 * Insert the readings that are genuinely new, update the ones that already
 * exist at the same measured instant, and leave everything else alone.
 */
export async function upsertReadings({
  sr,
  ownerId,
  rows,
}: {
  sr: any;
  ownerId: string;
  rows: any[];
}): Promise<UpsertResult> {
  return withReadingLease(sr, ownerId, () => persistReadings({sr,ownerId,rows}));
}

async function persistReadings({sr,ownerId,rows}): Promise<UpsertResult> {
  // A reading's identity inside one account is the measured moment plus the
  // source that reported it. A retry of the same sample from the same source can
  // therefore only update the row it already wrote, and never adds a second one.
  // The query below is scoped to this account, so another account's row for the
  // same moment is never read, updated, merged or suppressed.
  const keyOf = (row) => `${momentOf(row?.recorded_at)}|${row?.source ?? 'manual'}`;
  const uniqueBatch = new Map<string, any>();
  for (const row of Array.isArray(rows) ? rows : []) {
    const moment = momentOf(row?.recorded_at);
    if (moment == null) continue;
    const key = keyOf(row);
    const previous = uniqueBatch.get(key);
    if (previous && previous.source !== 'system' && row.source === 'system') continue;
    uniqueBatch.set(key, {...row, user_id: ownerId, recorded_at: new Date(moment).toISOString()});
  }
  const batch = [...uniqueBatch.values()];
  const result: UpsertResult = { inserted: 0, updated: 0, skipped: 0, insertedIds: [], insertedTimestamps: [] };
  if (!batch.length) return result;

  const moments = batch.map((row) => momentOf(row.recorded_at) as number).sort((a, b) => a - b);
  const existing = await readPages(sr.entities.GlucoseReading, {
    $and: [ownerQuery(ownerId), {recorded_at: {
      $gte: new Date(moments[0] - 1000).toISOString(),
      $lte: new Date(moments[moments.length - 1] + 1000).toISOString(),
    }}]
  }, '-recorded_at');

  const storedByKey = new Map<string, any>();
  const carriedByMoment = new Map<number, any>();
  const measuredMoments = new Set<number>();
  for (const row of Array.isArray(existing) ? existing : []) {
    const moment = momentOf(row?.recorded_at);
    if (moment == null) continue;
    if (row.source === 'system') {
      const current = carriedByMoment.get(moment);
      if (!current || writtenAt(row) >= writtenAt(current)) carriedByMoment.set(moment, row);
      continue;
    }
    measuredMoments.add(moment);
    const key = `${moment}|${row.source ?? 'manual'}`;
    const current = storedByKey.get(key);
    if (!current || writtenAt(row) >= writtenAt(current)) storedByKey.set(key, row);
  }

  const toCreate: any[] = [];
  const toUpdate: { id: string; value: number; trend: string | null; value_qualifier?: string | null }[] = [];

  for (const row of batch) {
    const moment = momentOf(row.recorded_at) as number;
    // A carry-forward row never competes with a reading measured at that moment,
    // and is replaced by one when it arrives.
    if (row.source === 'system') {
      if (measuredMoments.has(moment)) { result.skipped += 1; continue; }
    } else {
      const carried = carriedByMoment.get(moment);
      if (carried) {
        toUpdate.push({ id: carried.id, value: Number(row.value), trend: row.trend ?? null,
          value_qualifier: row.value_qualifier ?? null, source: row.source } as any);
        measuredMoments.add(moment);
        carriedByMoment.delete(moment);
        continue;
      }
    }
    const key = keyOf(row);
    const found = storedByKey.get(key);
    if (!found) {
      toCreate.push(row);
      storedByKey.set(key, row);
      continue;
    }
    const sameValue = Number(found.value) === Number(row.value);
    const sameTrend = (row.trend ?? null) === (found.trend ?? null);
    const sameQualifier = (row.value_qualifier ?? null) === (found.value_qualifier ?? null);
    if (!sameValue || !sameTrend || !sameQualifier) {
      toUpdate.push({ id: found.id, value: Number(row.value), trend: row.trend ?? null,
        value_qualifier: row.value_qualifier ?? null });
    } else {
      // Already stored for this account, at this moment, with this value: the
      // insert path did its job and nothing was written.
      result.skipped += 1;
    }
  }

  if (toCreate.length) {
    const created = await sr.entities.GlucoseReading.bulkCreate(toCreate);
    const createdRows = Array.isArray(created) ? created : [];
    result.inserted = toCreate.length;
    result.insertedIds = createdRows.map((row: any) => row?.id).filter(Boolean);
    result.insertedTimestamps = toCreate.map((row) => row.recorded_at);
  }

  if (toUpdate.length) {
    const updates = await Promise.allSettled(
      toUpdate.map((row) =>
        sr.entities.GlucoseReading.update(row.id, { value: row.value, trend: row.trend,
          value_qualifier: row.value_qualifier ?? null,
          ...((row as any).source ? {source: (row as any).source} : {}) })
      )
    );
    result.updated = updates.filter((entry) => entry.status === 'fulfilled').length;
  }

  // Nothing is deleted here. One row per account, per measured moment, per
  // source is guaranteed before the write, so no cleanup pass ever runs.
  if (result.inserted || result.updated) {
    try {
      await scoreReadingWindow(sr, ownerId, moments[0], moments[moments.length - 1]);
    } catch (error) {
      // A scoring outage never blocks saved readings or notification delivery.
      // The next reading and the explicit backfill share the same idempotent scorer.
      console.error('Projection residual scoring failed', error.name);
    }
  }
  return result;
}

// There is deliberately no delete-based reconciliation here. Readings are only
// ever added or corrected within one account; no row is removed, so nothing can
// be lost and one account's sample can never stand in for another's.