// 本機版資料庫：用 PGlite（WebAssembly 版的 Postgres）執行和 Supabase 完全相同的 supabase/schema.sql，
// 並模擬 Supabase（PostgREST）的 RPC 呼叫方式。用於本機開發、自動化測試，以及現場備援（筆電＋熱點）。
import { PGlite } from '@electric-sql/pglite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SCHEMA_SQL = readFileSync(join(root, 'supabase', 'schema.sql'), 'utf8');

export interface SeedPerson {
  name: string;
  birthday: string;
  /** 假的 MVP（本機彩排用） */
  url?: string;
  title?: string;
  selfRec?: boolean;
}

export interface DbOptions {
  /** null = 只在記憶體（測試用） */
  dataDir: string | null;
  adminPassword: string;
  /** 自薦點評頁的密碼（沒給就只能用管理員密碼進點評頁） */
  reviewPassword?: string;
  /** 名單是空的時候放入的假資料 */
  seed?: SeedPerson[];
}

export class RpcError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface Signature {
  args: string[];
  types: string[];
}

export type Db = Awaited<ReturnType<typeof openDb>>;

export async function openDb(opts: DbOptions) {
  if (opts.dataDir) mkdirSync(opts.dataDir, { recursive: true });
  const pg = opts.dataDir ? new PGlite(opts.dataDir) : new PGlite();
  await pg.waitReady;
  await pg.exec(SCHEMA_SQL);
  await pg.query('select vote.set_admin_password($1)', [opts.adminPassword]);
  if (opts.reviewPassword) await pg.query('select vote.set_review_password($1)', [opts.reviewPassword]);
  if (opts.seed?.length) {
    const { rows } = await pg.query<{ n: number }>('select count(*)::int as n from vote.account');
    if (rows[0].n === 0) {
      for (const p of opts.seed) {
        const { rows: ids } = await pg.query<{ id: number }>(
          'insert into vote.account (name_key, name) values (vote.name_key($1), vote.norm_name($1)) returning id',
          [p.name],
        );
        const id = ids[0].id;
        await pg.query('select vote.set_password($1, $2)', [id, p.birthday]);
        if (p.url) {
          await pg.query('insert into vote.entry (account_id, title, url, self_rec) values ($1, $2, $3, $4)', [
            id,
            p.title ?? '',
            p.url,
            p.selfRec ?? false,
          ]);
        }
      }
    }
  }

  // 讀出 public.vote_* 函式的參數，模擬 PostgREST 的具名參數呼叫
  const sigRows = await pg.query<{ name: string; args: string[] | null; types: string[] }>(
    `select p.proname as name, p.proargnames as args,
            array(select format_type(t, null) from unnest(p.proargtypes::oid[]) t) as types
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'vote\\_%'`,
  );
  const signatures = new Map<string, Signature>();
  for (const r of sigRows.rows) signatures.set(r.name, { args: r.args ?? [], types: r.types });

  async function rpc(fn: string, body: unknown): Promise<unknown> {
    const sig = signatures.get(fn);
    if (!sig) throw new RpcError(404, `找不到函式 ${fn}`);
    const params = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
    const parts: string[] = [];
    const values: unknown[] = [];
    for (const key of Object.keys(params)) {
      const idx = sig.args.indexOf(key);
      if (idx < 0) throw new RpcError(404, `函式 ${fn} 沒有參數 ${key}`);
      const type = sig.types[idx];
      const v = params[key];
      values.push(v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : String(v));
      parts.push(`"${key}" => $${values.length}::${type}`);
    }
    try {
      const { rows } = await pg.query<{ r: unknown }>(`select public.${fn}(${parts.join(', ')}) as r`, values);
      return rows[0]?.r ?? null;
    } catch (err) {
      throw new RpcError(400, (err as Error).message);
    }
  }

  return {
    rpc,
    pg,
    async close() {
      await pg.close();
    },
  };
}
