import { PGlite } from '@electric-sql/pglite';

/** The only database surface repositories use. PGlite implements it now; a hosted driver later. */
export interface SqlClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs `fn` in one transaction (BEGIN … COMMIT, ROLLBACK on throw). */
  transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T>;
  /** Multi-statement script, for migrations. */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

function wrap(pg: PGlite, inTx: boolean): SqlClient {
  const c: SqlClient = {
    async query<T>(sql: string, params: unknown[] = []) {
      return (await pg.query<T>(sql, params)).rows;
    },
    async transaction<T>(fn: (tx: SqlClient) => Promise<T>) {
      if (inTx) return fn(c); // already inside a transaction
      return pg.transaction(async (t) => fn(wrapTx(t)));
    },
    async exec(sql) {
      await pg.exec(sql);
    },
    async close() {
      await pg.close();
    },
  };
  return c;
}

function wrapTx(t: { query: PGlite['query']; exec: PGlite['exec'] }): SqlClient {
  const c: SqlClient = {
    async query<T>(sql: string, params: unknown[] = []) {
      return (await t.query<T>(sql, params)).rows;
    },
    transaction: (fn) => fn(c),
    exec: async (sql) => {
      await t.exec(sql);
    },
    close: async () => {},
  };
  return c;
}

/** `dataDir` undefined or 'memory://' gives an isolated in-memory database (tests). */
export async function openPglite(dataDir?: string): Promise<SqlClient> {
  const pg = await PGlite.create(dataDir && dataDir !== 'memory://' ? dataDir : undefined);
  return wrap(pg, false);
}
