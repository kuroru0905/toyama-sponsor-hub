// 求人きっぷ（入場した若者に、公式LINEで求人ページの案内を送る）
//
// 配信ルール（仕様）
// ・送る相手：求人配信ありのライブに入場（チケットを使用済み）した人で、「求人のお知らせを受け取らない」にしていない人だけ。
//   年齢・性別などで絞らない（データベースの関数 machikippu_job_delivery_targets で決める）
// ・1ライブにつき1人1回（job_page_deliveries の event_id + line_user_id は重複不可）。別のライブに入場したら、その分は送ってよい
// ・タイミング：終演後すぐ（終演予定、無ければ開演＋3時間）か、指定日時。定期処理（5分ごと）で送る。運営の手動送信もできる
// ・公開中の求人が0件なら送らず、管理画面に理由を出す。今月の送信できる通数が足りないときも送らない
// ・リンクにはライブのIDだけを付ける（どの案内から来たか分かるように。個人を特定する値は付けない）
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { lineMessageQuota, multicastLine, retryKeyFromSeed } from '@/lib/lineMessaging';
import { corporateFollowEnd, fetchAllRows } from '@/lib/jobPostings';
import { visitPhase, type VisitSlot } from '@/lib/visitRules';

const LIFF_URL = process.env.LIFF_URL || 'https://liff.line.me/2012539866-QYeWMdED';
const DEFAULT_SHOW_HOURS = 3; // 終演予定が空のとき、開演からこの時間で終わったとみなす
const AUTO_SEND_WINDOW_DAYS = 14; // これより古いライブには自動では送らない（設定を後から入れたときの誤送信防止）
const CHUNK = 500; // multicast の1回の宛先上限
const RETRY_FAILED_AFTER_MS = 10 * 60 * 1000; // 送れなかった行を、この時間のあとに送り直す

export const jobPageUrl = (eventId: string) => `${LIFF_URL}/jobs?e=${eventId}`;
export const visitPageUrl = (eventId: string) => `${LIFF_URL}/visits?e=${eventId}`;
export const settingsUrl = () => `${LIFF_URL}/settings`;

type EventRow = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  cancelled_at: string | null;
  job_delivery_enabled: boolean;
  job_delivery_timing: 'after_event' | 'scheduled';
  job_delivery_scheduled_at: string | null;
  job_delivery_sent_at: string | null;
  job_delivery_note: string | null;
};
const EVENT_COLS =
  'id, title, starts_at, ends_at, cancelled_at, job_delivery_enabled, job_delivery_timing, job_delivery_scheduled_at, job_delivery_sent_at, job_delivery_note';

// 送る予定の時刻
export function dueAt(ev: Pick<EventRow, 'starts_at' | 'ends_at' | 'job_delivery_timing' | 'job_delivery_scheduled_at'>): string {
  if (ev.job_delivery_timing === 'scheduled' && ev.job_delivery_scheduled_at) return ev.job_delivery_scheduled_at;
  if (ev.ends_at) return ev.ends_at;
  return new Date(new Date(ev.starts_at).getTime() + DEFAULT_SHOW_HOURS * 3600 * 1000).toISOString();
}

// 求人ページに載っている求人の数（公開中で、掲載終了日を過ぎていないもの）
export async function publishedJobCount(): Promise<number> {
  const { count, error } = await supabaseAdmin
    .from('job_postings')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'published')
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
  if (error) throw error;
  return count ?? 0;
}

// 申込を受け付けている見学きっぷがあるか（あるときだけ、メッセージに「見学・体験を見る」を足す）。読めなくても求人きっぷは送る
async function hasOpenVisits(): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('workplace_visits')
    .select('sponsor_id, slots, apply_deadline')
    .eq('status', 'published')
    .gt('apply_deadline', new Date().toISOString());
  if (error) {
    console.error('[job-kippu] 見学きっぷを読めませんでした', error.message);
    return false;
  }
  for (const v of data ?? []) {
    if (visitPhase(v as { slots: VisitSlot[]; apply_deadline: string | null }) === 'open' && (await corporateFollowEnd(v.sponsor_id as string))) return true;
  }
  return false;
}

// 送る相手（入場済み・お知らせ停止していない）
async function targets(eventId: string): Promise<string[]> {
  const rows = await fetchAllRows<{ line_user_id: string }>((from, to) =>
    supabaseAdmin.rpc('machikippu_job_delivery_targets', { ev: eventId }).range(from, to)
  );
  return Array.from(new Set(rows.map((r) => r.line_user_id).filter(Boolean)));
}

// すでに送れた人
async function sentUsers(eventId: string): Promise<Set<string>> {
  const rows = await fetchAllRows<{ line_user_id: string }>((from, to) =>
    supabaseAdmin.from('job_page_deliveries').select('line_user_id').eq('event_id', eventId).not('sent_at', 'is', null).order('id').range(from, to)
  );
  return new Set(rows.map((r) => r.line_user_id));
}

export type DeliveryEstimate = {
  entered: number; // 入場済みでお知らせを止めていない人
  alreadySent: number;
  toSend: number; // これから送る人数（＝使う通数）
  optedOut: number; // 入場済みのうち、お知らせを止めている人
  publishedJobs: number;
  quota: { limit: number | null; used: number; remaining: number | null } | null;
  opened: number; // 求人ページを開いた人
};

export async function estimateDelivery(eventId: string): Promise<DeliveryEstimate> {
  const [t, sent, jobs, quota, enteredAll, opened] = await Promise.all([
    targets(eventId),
    sentUsers(eventId),
    publishedJobCount(),
    lineMessageQuota(),
    fetchAllRows<{ line_user_id: string }>((from, to) =>
      supabaseAdmin.from('ticket_orders').select('line_user_id').eq('event_id', eventId).eq('status', 'used').order('id').range(from, to)
    ),
    supabaseAdmin.from('job_page_deliveries').select('id', { count: 'exact', head: true }).eq('event_id', eventId).not('opened_at', 'is', null),
  ]);
  const enteredUsers = new Set(enteredAll.map((r) => r.line_user_id));
  const toSend = t.filter((u) => !sent.has(u)).length;
  return {
    entered: t.length,
    alreadySent: sent.size,
    toSend,
    optedOut: Math.max(0, enteredUsers.size - t.length),
    publishedJobs: jobs,
    quota,
    opened: opened.count ?? 0,
  };
}

function flexMessage(eventTitle: string, eventId: string, withVisits: boolean) {
  const title = eventTitle.length > 40 ? `${eventTitle.slice(0, 39)}…` : eventTitle;
  return {
    type: 'flex',
    altText: `${title}に来てくれた方へ。登別の企業の求人をまとめました`,
    contents: {
      type: 'bubble',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#1a5cff',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: '求人きっぷ', color: '#ffffff', weight: 'bold', size: 'sm' },
          { type: 'text', text: `${title}に来てくれた方へ`, color: '#ffffff', weight: 'bold', size: 'lg', wrap: true, margin: 'sm' },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'md',
        contents: [
          { type: 'text', text: '登別の企業の求人をまとめました。気になる求人があれば、求人ページから企業へ直接応募できます。', wrap: true, size: 'md' },
          { type: 'text', text: 'このお知らせが不要な方は、設定から止められます。', wrap: true, size: 'xs', color: '#6b7280' },
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'button', style: 'primary', color: '#1a5cff', action: { type: 'uri', label: '求人を見る', uri: jobPageUrl(eventId) } },
          ...(withVisits
            ? [{ type: 'button', style: 'secondary', action: { type: 'uri', label: '見学・体験を見る', uri: visitPageUrl(eventId) } }]
            : []),
          { type: 'button', style: 'link', height: 'sm', action: { type: 'uri', label: 'お知らせを止める', uri: settingsUrl() } },
        ],
      },
    },
  };
}

const stamp = () =>
  new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export type SendResult = { ok: boolean; sent: number; message: string };

// 送る。manual = 運営が管理画面から送るとき（設定の「送る時刻」を待たない）
export async function sendJobKippu(eventId: string, opts: { manual: boolean }): Promise<SendResult> {
  const { data: ev, error } = await supabaseAdmin.from('live_events').select(EVENT_COLS).eq('id', eventId).maybeSingle();
  if (error) throw error;
  if (!ev) return { ok: false, sent: 0, message: 'ライブが見つかりません' };
  const e = ev as EventRow;
  if (!e.job_delivery_enabled) return { ok: false, sent: 0, message: 'このライブは求人配信「なし」です' };
  if (e.cancelled_at) return { ok: false, sent: 0, message: '中止になったライブには送りません' };
  if (new Date(e.starts_at).getTime() > Date.now()) return { ok: false, sent: 0, message: '開演前のため、まだ送れません（入場した人に送るため）' };

  const note = async (text: string, sent = false) => {
    await supabaseAdmin
      .from('live_events')
      .update(sent ? { job_delivery_note: text, job_delivery_sent_at: new Date().toISOString() } : { job_delivery_note: text })
      .eq('id', e.id);
  };

  // 公開中の求人がなければ送らない
  if ((await publishedJobCount()) === 0) {
    const msg = '公開中の求人がないため送信しませんでした';
    await note(`${msg}（${stamp()}）`);
    return { ok: false, sent: 0, message: msg };
  }

  // まだ送っていない相手
  const all = await targets(e.id);
  const sent = await sentUsers(e.id);
  const pendingUsers = all.filter((u) => !sent.has(u));
  if (pendingUsers.length === 0) {
    const msg = all.length === 0 ? '送る相手がいませんでした（入場した人がいない、または全員がお知らせを止めています）' : '全員に送信済みです';
    await note(`${msg}（${stamp()}）`, true);
    return { ok: true, sent: 0, message: msg };
  }

  // 今月の送信できる通数が足りなければ送らない
  const quota = await lineMessageQuota();
  if (quota && quota.remaining !== null && quota.remaining < pendingUsers.length) {
    const msg = `今月の送信できる通数が足りないため送信しませんでした（送る予定 ${pendingUsers.length}通・残り ${quota.remaining}通）`;
    await note(`${msg}（${stamp()}）`);
    return { ok: false, sent: 0, message: msg };
  }

  // 送信の記録を先に作る（同じライブ・同じ人の行は1つだけ＝並行して動いても二重に送らない）
  const { data: claimed, error: insError } = await supabaseAdmin
    .from('job_page_deliveries')
    .upsert(
      pendingUsers.map((u) => ({ event_id: e.id, line_user_id: u })),
      { onConflict: 'event_id,line_user_id', ignoreDuplicates: true }
    )
    .select('id, line_user_id');
  if (insError) throw insError;
  // 前回送れなかった行（作ってから時間がたった、未送信のもの）も送り直す
  const { data: stale } = await supabaseAdmin
    .from('job_page_deliveries')
    .select('id, line_user_id')
    .eq('event_id', e.id)
    .is('sent_at', null)
    .lt('created_at', new Date(Date.now() - RETRY_FAILED_AFTER_MS).toISOString());
  const rows = [...(claimed ?? []), ...(stale ?? [])].filter((r, i, arr) => arr.findIndex((x) => x.id === r.id) === i);
  const allowed = new Set(pendingUsers);
  const sendRows = rows.filter((r) => allowed.has(r.line_user_id as string)); // 送る直前にお知らせを止めた人は除く

  const message = flexMessage(e.title, e.id, await hasOpenVisits());
  let ok = 0;
  let failed = 0;
  for (let i = 0; i < sendRows.length; i += CHUNK) {
    const chunk = sendRows.slice(i, i + CHUNK);
    const key = retryKeyFromSeed(`job-kippu:${e.id}:${chunk.map((r) => r.id).sort().join(',')}`);
    const done = await multicastLine(
      chunk.map((r) => r.line_user_id as string),
      [message],
      key
    );
    if (done) {
      ok += chunk.length;
      await supabaseAdmin
        .from('job_page_deliveries')
        .update({ sent_at: new Date().toISOString() })
        .in('id', chunk.map((r) => r.id as string));
    } else {
      failed += chunk.length;
    }
  }

  if (failed > 0) {
    const msg = `${ok}人に送信、${failed}人は送れませんでした（LINEの設定・通信を確かめて、もう一度「送信する」を押してください）`;
    await note(`${msg}（${stamp()}）`);
    return { ok: false, sent: ok, message: msg };
  }
  const msg = `${ok}人に求人きっぷを送りました${opts.manual ? '（手動）' : ''}`;
  await note(`${msg}（${stamp()}）`, true);
  return { ok: true, sent: ok, message: msg };
}

// 定期処理：送る時刻が来たライブに送る（5分ごと）。送らなかった理由が残っているライブは、運営が手動で送るまで自動では触らない
export async function runDueJobDeliveries(): Promise<{ eventId: string; result: SendResult }[]> {
  const now = Date.now();
  const { data, error } = await supabaseAdmin
    .from('live_events')
    .select(EVENT_COLS)
    .eq('job_delivery_enabled', true)
    .is('job_delivery_sent_at', null)
    .is('job_delivery_note', null)
    .is('cancelled_at', null)
    .gte('starts_at', new Date(now - AUTO_SEND_WINDOW_DAYS * 86400 * 1000).toISOString())
    .lte('starts_at', new Date(now).toISOString());
  if (error) throw error;
  const out: { eventId: string; result: SendResult }[] = [];
  for (const ev of (data ?? []) as EventRow[]) {
    if (new Date(dueAt(ev)).getTime() > now) continue;
    try {
      out.push({ eventId: ev.id, result: await sendJobKippu(ev.id, { manual: false }) });
    } catch (err) {
      console.error('[job-kippu] 送信でエラー', ev.id, err);
      await supabaseAdmin.from('live_events').update({ job_delivery_note: `送信中にエラーが起きました（${stamp()}）` }).eq('id', ev.id);
    }
  }
  return out;
}
