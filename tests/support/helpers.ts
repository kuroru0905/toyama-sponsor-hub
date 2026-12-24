import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';

// ---- 外のサービス（Stripe など）への通信の模擬 ----
export type OutsideCall = { url: string; method: string; body: string; headers: Headers };
export const outside: { calls: OutsideCall[]; reply: ((c: OutsideCall) => Response | null | undefined) | null } = { calls: [], reply: null };

// ---- データベース ----
export function sql(query: string): string {
  return execFileSync('psql', [process.env.TEST_LOCAL_DATABASE_URL!, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', query], { encoding: 'utf8' }).trim();
}

export function resetDb() {
  sql(`set client_min_messages = warning; do $$ declare t text; begin
    for t in select tablename from pg_tables where schemaname = 'public' loop execute format('truncate table public.%I cascade', t); end loop;
  end $$`);
}

export const db = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, 'test-service-role', { auth: { persistSession: false, autoRefreshToken: false } });

async function insert(table: string, row: Record<string, unknown>) {
  const { data, error } = await db().from(table).insert(row).select('*').single();
  if (error) throw new Error(`${table}: ${error.message}`);
  return data as Record<string, any>;
}

export async function rowOf(table: string, id: string) {
  const { data, error } = await db().from(table).select('*').eq('id', id).single();
  if (error) throw new Error(`${table}: ${error.message}`);
  return data as Record<string, any>;
}

export const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

export const addEvent = (over: Record<string, unknown> = {}) =>
  insert('live_events', { title: 'テスト公演', venue: 'テスト会場', starts_at: hoursFromNow(24 * 30), price_jpy: 500, capacity: 10, ...over });

export const addOrder = (eventId: string, over: Record<string, unknown> = {}) =>
  insert('ticket_orders', { event_id: eventId, line_user_id: `U${randomUUID()}`, amount_jpy: 500, status: 'pending', stripe_session_id: `cs_${randomUUID()}`, ...over });

export const addSponsor = (over: Record<string, unknown> = {}) =>
  insert('sponsors', { tier: 'corporate', applicant_name: 'テスト', display_name: 'テスト株式会社', email: 'company@example.com', status: 'active', ...over });

// follow_end_date は、データベースが公演の日から自動で決める
export const addSponsorship = (sponsorId: string, eventId: string, over: Record<string, unknown> = {}) =>
  insert('event_sponsorships', {
    sponsor_id: sponsorId, event_id: eventId, tier: 'corporate', amount_jpy: 30000, status: 'paid', payment_method: 'card', follow_end_date: '2000-01-01', ...over,
  });

export const addGenre = () => insert('job_genres', { name: 'テストの仕事' });

// ---- APIの呼び出し ----
export function request(path: string, opts: { method?: string; as?: string; body?: unknown } = {}): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: opts.method ?? 'POST',
    headers: { 'content-type': 'application/json', ...(opts.as ? { authorization: `Bearer user:${opts.as}` } : {}) },
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  });
}
export const params = (id: string) => ({ params: Promise.resolve({ id }) });
