// 自動テスト用の、手元だけで動く小さな Supabase。本番には一切つながらない
//
// ・空の Postgres に supabase/schema.sql を流し、PostgREST（Supabase のデータAPIと同じもの）を立てる
// ・ログイン（/auth/v1/user）は模擬。「Bearer user:<メール>」をそのメールの人として扱う
// ・画像の保存（/storage/v1）は、何もせず成功を返す
//
// 必要なもの：psql と、手元の Postgres。接続先は TEST_DATABASE_URL（管理者で入れるもの）で渡す
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

const POSTGREST_VERSION = 'v13.0.7';
const POSTGREST_SHA256 = '4153f81ccc40e7b735edc89cd84b49da25ba27eb37d57c7f6a82c9005a0b762b';
const SCHEMA_SQL = path.resolve(__dirname, '../../supabase/schema.sql');

function psql(url: string, args: string[]) {
  execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-q', ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
}

async function postgrestBinary(cacheDir: string): Promise<string> {
  const bin = path.join(cacheDir, `postgrest-${POSTGREST_VERSION}`);
  if (existsSync(bin)) return bin;
  if (process.platform !== 'linux' || process.arch !== 'x64') {
    throw new Error('自動テストは Linux（x64）で動かしてください。Windows は WSL、Mac は GitHub の自動テストを使います');
  }
  mkdirSync(cacheDir, { recursive: true });
  const name = `postgrest-${POSTGREST_VERSION}-linux-static-x86-64.tar.xz`;
  const archive = path.join(cacheDir, name);
  // Node の fetch は環境のプロキシ設定を読まないため、curl で取る
  execFileSync('curl', ['-sSfL', '--retry', '3', '-o', archive, `https://github.com/PostgREST/postgrest/releases/download/${POSTGREST_VERSION}/${name}`]);
  const sum = createHash('sha256').update(readFileSync(archive)).digest('hex');
  if (sum !== POSTGREST_SHA256) throw new Error(`PostgREST のファイルが想定と違います（${sum}）`);
  execFileSync('tar', ['xJf', archive, '-C', cacheDir]);
  writeFileSync(bin, readFileSync(path.join(cacheDir, 'postgrest')), { mode: 0o755 });
  return bin;
}

async function freePort(): Promise<number> {
  const s = http.createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

// Supabase の入口の代わり。/rest/v1 は PostgREST へ渡す
function gateway(restPort: number): http.Server {
  return http.createServer((req, res) => {
    const url = req.url ?? '/';
    if (url.startsWith('/rest/v1/')) {
      const headers = { ...req.headers };
      delete headers.authorization; // 鍵の検査はしない（サーバーの権限でつなぐ）
      const up = http.request({ host: '127.0.0.1', port: restPort, path: url.slice('/rest/v1'.length), method: req.method, headers }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      });
      up.on('error', () => res.writeHead(502).end());
      req.pipe(up);
      return;
    }
    if (url.startsWith('/auth/v1/user')) {
      const email = /^Bearer user:(.+)$/.exec(req.headers.authorization ?? '')?.[1];
      res.writeHead(email ? 200 : 401, { 'content-type': 'application/json' });
      res.end(JSON.stringify(email ? { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', email } : { message: 'invalid token' }));
      return;
    }
    if (url.startsWith('/storage/v1/')) {
      req.resume();
      res.writeHead(200, { 'content-type': 'application/json' }).end('[]');
      return;
    }
    res.writeHead(404).end();
  });
}

export type LocalSupabase = { url: string; databaseUrl: string; stop: () => Promise<void> };

export async function startLocalSupabase(cacheDir: string): Promise<LocalSupabase> {
  const admin = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:5432/postgres';
  const host = new URL(admin).hostname;
  if (!['127.0.0.1', 'localhost'].includes(host)) {
    throw new Error(`自動テストは手元のデータベースだけで動かします（TEST_DATABASE_URL の接続先が ${host} です）`);
  }

  const name = `machikippu_test_${process.pid}`;
  const databaseUrl = Object.assign(new URL(admin), { pathname: `/${name}` }).toString();
  for (const [role, opt] of [['anon', ''], ['authenticated', ''], ['service_role', 'bypassrls']]) {
    psql(admin, ['-c', `do $$ begin if not exists (select 1 from pg_roles where rolname = '${role}') then create role ${role} nologin ${opt}; end if; end $$`]);
  }
  psql(admin, ['-c', `create database ${name}`]);

  let rest: ChildProcess | null = null;
  let server: http.Server | null = null;
  const stop = async () => {
    if (rest && rest.exitCode === null) {
      const done = new Promise((r) => rest!.once('exit', r));
      rest.kill();
      await done;
    }
    if (server) {
      server.closeAllConnections();
      await new Promise((r) => server!.close(r));
    }
    psql(admin, ['-c', `drop database if exists ${name} with (force)`]);
  };

  try {
    psql(databaseUrl, ['-f', SCHEMA_SQL]);
    const port = await freePort();
    rest = spawn(await postgrestBinary(cacheDir), [], {
      env: {
        ...process.env,
        PGRST_DB_URI: databaseUrl,
        PGRST_DB_SCHEMAS: 'public',
        PGRST_DB_ANON_ROLE: 'service_role',
        PGRST_SERVER_HOST: '127.0.0.1',
        PGRST_SERVER_PORT: String(port),
        PGRST_LOG_LEVEL: 'crit',
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let log = '';
    rest.stderr!.on('data', (d) => (log += d));
    for (let i = 0; ; i++) {
      const ok = await fetch(`http://127.0.0.1:${port}/live_events?limit=0`).then((r) => r.ok, () => false);
      if (ok) break;
      if (i > 100 || rest.exitCode !== null) throw new Error(`PostgREST が起動しませんでした\n${log}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    server = gateway(port);
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, databaseUrl, stop };
  } catch (e) {
    await stop();
    throw e;
  }
}
