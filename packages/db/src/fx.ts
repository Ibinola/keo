// Stored daily reference rates (F16, D73; migration 0013). Snapshots are append-only.
import { RATE_PROVIDER, RATE_SCALE, type FxObservation, type FxSnapshot } from '@keo/shared';
import { UUID_RE } from './ownership';
import type { Db } from './util';

type Row = Record<'id' | 'updated_at' | 'next_update_at' | 'ngn' | 'gbp' | 'eur', unknown>;
const COLUMNS =
  'id, updated_at, next_update_at, ngn_micro::text as ngn, gbp_micro::text as gbp, eur_micro::text as eur';
const iso = (v: unknown) => new Date(v as string | Date).toISOString();
const toSnapshot = (r: Row): FxSnapshot => ({
  id: r.id as string,
  updatedAt: iso(r.updated_at),
  nextUpdateAt: iso(r.next_update_at),
  perUsdMicro: {
    USD: RATE_SCALE,
    NGN: BigInt(r.ngn as string),
    GBP: BigInt(r.gbp as string),
    EUR: BigInt(r.eur as string),
  },
});

/** The snapshot with the newest provider time, whatever its age. */
export async function latestFx(db: Db): Promise<FxSnapshot | null> {
  const r = await db.query<Row>(
    `select ${COLUMNS} from fx_snapshots where provider = $1 order by updated_at desc limit 1`,
    [RATE_PROVIDER.id],
  );
  return r[0] ? toSnapshot(r[0]) : null;
}

export async function fxById(db: Db, id: string): Promise<FxSnapshot | null> {
  if (!UUID_RE.test(id)) return null;
  const r = await db.query<Row>(`select ${COLUMNS} from fx_snapshots where id = $1`, [id]);
  return r[0] ? toSnapshot(r[0]) : null;
}

/** Stores a validated answer. The same provider update is stored once and never rewritten. */
export async function saveFx(db: Db, fx: FxObservation): Promise<void> {
  await db.query(
    `insert into fx_snapshots(provider, updated_at, next_update_at, ngn_micro, gbp_micro, eur_micro)
     values ($1,$2,$3,$4,$5,$6) on conflict (provider, updated_at) do nothing`,
    [
      RATE_PROVIDER.id,
      fx.updatedAt,
      fx.nextUpdateAt,
      fx.perUsdMicro.NGN.toString(),
      fx.perUsdMicro.GBP.toString(),
      fx.perUsdMicro.EUR.toString(),
    ],
  );
}

/** Takes the turn to ask the provider, holding everyone else off until `until`. */
export async function takeFxTurn(db: Db, now: Date, until: Date): Promise<boolean> {
  const r = await db.query(
    `insert into fx_refreshes(provider, not_before) values ($1, $3)
     on conflict (provider) do update set not_before = excluded.not_before
       where fx_refreshes.not_before <= $2
     returning 1`,
    [RATE_PROVIDER.id, now.toISOString(), until.toISOString()],
  );
  return r.length === 1;
}

/** After an answer: when the provider may next be asked. */
export async function setFxTurn(db: Db, notBefore: Date): Promise<void> {
  await db.query('update fx_refreshes set not_before = $2 where provider = $1', [
    RATE_PROVIDER.id,
    notBefore.toISOString(),
  ]);
}
