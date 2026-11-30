// 求人ごとの集計（閲覧数・応募ボタンのタップ数、ライブごとの内訳）
// 返すのは数だけ。誰が見たか・押したかの個別の行は返さない（企業にも運営画面にも出さない）
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { fetchAllRows } from '@/lib/jobPostings';

export type JobStat = {
  views: number;
  applyClicks: number;
  // ライブごとの内訳（求人きっぷから来た分）。eventId = null は求人きっぷ以外（LINEの外で開かれた・直接開いた）
  byEvent: { eventId: string | null; eventTitle: string; views: number; applyClicks: number }[];
};

type Row = { posting_id: string; event_type: 'view' | 'apply_click'; delivery_id: string | null };

export async function jobStats(postingIds: string[]): Promise<Record<string, JobStat>> {
  const out: Record<string, JobStat> = {};
  postingIds.forEach((id) => (out[id] = { views: 0, applyClicks: 0, byEvent: [] }));
  if (postingIds.length === 0) return out;

  const rows = await fetchAllRows<Row>((from, to) =>
    supabaseAdmin
      .from('job_posting_events')
      .select('posting_id, event_type, delivery_id')
      .in('posting_id', postingIds)
      .order('id')
      .range(from, to)
  );

  // 求人きっぷ（送信記録）→ ライブ
  const deliveryIds = Array.from(new Set(rows.map((r) => r.delivery_id).filter((x): x is string => !!x)));
  const deliveryEvent: Record<string, string> = {};
  for (let i = 0; i < deliveryIds.length; i += 200) {
    const { data } = await supabaseAdmin.from('job_page_deliveries').select('id, event_id').in('id', deliveryIds.slice(i, i + 200));
    (data ?? []).forEach((d) => (deliveryEvent[d.id as string] = d.event_id as string));
  }
  const eventIds = Array.from(new Set(Object.values(deliveryEvent)));
  const eventTitle: Record<string, string> = {};
  if (eventIds.length > 0) {
    const { data } = await supabaseAdmin.from('live_events').select('id, title').in('id', eventIds);
    (data ?? []).forEach((e) => (eventTitle[e.id as string] = e.title as string));
  }

  const per: Record<string, Record<string, { views: number; applyClicks: number }>> = {};
  rows.forEach((r) => {
    const s = out[r.posting_id];
    if (!s) return;
    if (r.event_type === 'view') s.views += 1;
    else s.applyClicks += 1;
    const ev = (r.delivery_id && deliveryEvent[r.delivery_id]) || '';
    per[r.posting_id] ??= {};
    per[r.posting_id][ev] ??= { views: 0, applyClicks: 0 };
    if (r.event_type === 'view') per[r.posting_id][ev].views += 1;
    else per[r.posting_id][ev].applyClicks += 1;
  });
  Object.entries(per).forEach(([pid, m]) => {
    out[pid].byEvent = Object.entries(m)
      .map(([ev, v]) => ({ eventId: ev || null, eventTitle: ev ? eventTitle[ev] ?? '（削除されたライブ）' : '求人きっぷ以外から', ...v }))
      .sort((a, b) => (a.eventId === null ? 1 : b.eventId === null ? -1 : a.eventTitle.localeCompare(b.eventTitle, 'ja')));
  });
  return out;
}
