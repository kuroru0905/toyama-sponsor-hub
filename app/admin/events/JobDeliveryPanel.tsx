'use client';

// 管理画面：ライブごとの求人きっぷ（送信予定数・送信状況・手動送信）
// 送る前に、送る人数と今月の送信できる通数を見せて確認させる
import React, { useCallback, useEffect, useState } from 'react';
import { useAdmin } from '../AdminShell';

type Estimate = {
  entered: number;
  alreadySent: number;
  toSend: number;
  optedOut: number;
  publishedJobs: number;
  quota: { limit: number | null; used: number; remaining: number | null } | null;
  opened: number;
};
type Ev = {
  title: string;
  starts_at: string;
  cancelled_at: string | null;
  job_delivery_timing: 'after_event' | 'scheduled';
  job_delivery_sent_at: string | null;
  job_delivery_note: string | null;
  due_at: string;
};

const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' })
    : '—';

export default function JobDeliveryPanel({ eventId, onSent }: { eventId: string; onSent: () => void }) {
  const { token } = useAdmin();
  const [ev, setEv] = useState<Ev | null>(null);
  const [est, setEst] = useState<Estimate | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/events/${eventId}/job-delivery`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || '読み込めませんでした');
      setEv(j.event);
      setEst(j.estimate);
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : '読み込めませんでした' });
    } finally {
      setLoading(false);
    }
  }, [eventId, token]);

  useEffect(() => {
    load();
  }, [load]);

  const send = async () => {
    if (!est) return;
    setSending(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/events/${eventId}/job-delivery`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmCount: est.toSend }),
      });
      const j = await res.json().catch(() => ({}));
      setMsg({ tone: res.ok ? 'ok' : 'danger', text: j.message || j.error || (res.ok ? '送りました' : '送れませんでした') });
      setConfirming(false);
      await load();
      onSent();
    } finally {
      setSending(false);
    }
  };

  if (loading && !est) return <div className="mb-4 rounded-ctl border border-brand-line bg-brand-soft p-4 text-sm text-ink-2">求人きっぷの状況を読み込み中…</div>;
  if (!ev || !est) return msg ? <div className="mb-4 rounded-ctl border border-danger-line bg-danger-soft p-4 text-sm">{msg.text}</div> : null;

  const started = new Date(ev.starts_at).getTime() <= Date.now();
  const shortQuota = est.quota && est.quota.remaining !== null && est.quota.remaining < est.toSend;
  const canSend = started && !ev.cancelled_at && est.toSend > 0 && est.publishedJobs > 0 && !shortQuota;

  return (
    <div className="mb-4 space-y-3 rounded-ctl border border-brand-line bg-brand-soft p-4 text-sm">
      <p className="font-semibold text-ink">求人きっぷ</p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ['送る予定', ev.job_delivery_sent_at ? `送信済み ${fmt(ev.job_delivery_sent_at)}` : `${fmt(ev.due_at)}（${ev.job_delivery_timing === 'scheduled' ? '指定日時' : '終演後すぐ'}）`],
          ['これから送る人数', `${est.toSend}人`],
          ['送信済み', `${est.alreadySent}人（ページを開いた ${est.opened}人）`],
          ['お知らせ停止', `${est.optedOut}人（送りません）`],
          ['公開中の求人', `${est.publishedJobs}件`],
          [
            '今月の送信できる通数',
            est.quota ? (est.quota.limit === null ? `上限なし（使用 ${est.quota.used}通）` : `残り ${est.quota.remaining}通（上限 ${est.quota.limit}通）`) : '確認できません',
          ],
        ].map(([k, v]) => (
          <div key={k} className="rounded-ctl bg-paper px-3 py-2">
            <dt className="text-xs font-semibold text-ink-3">{k}</dt>
            <dd className="font-semibold text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      {ev.job_delivery_note && <p className="text-ink-2">前回の結果：{ev.job_delivery_note}</p>}
      {est.publishedJobs === 0 && <p className="font-semibold text-danger">公開中の求人がないため、今は送れません（送る時刻が来ても送らず、理由をここに残します）。</p>}
      {shortQuota && <p className="font-semibold text-danger">今月の送信できる通数が足りません。送る人数を減らすことはできないため、プランを見直すか来月まで待ってください。</p>}
      {!started && <p className="text-ink-2">開演前です。入場した人に送るため、開演後に送れるようになります。</p>}
      {msg && <p className={msg.tone === 'ok' ? 'font-semibold text-ok' : 'font-semibold text-danger'}>{msg.text}</p>}

      {confirming ? (
        <div className="flex flex-wrap items-center gap-2 rounded-ctl border border-warn-line bg-warn-soft px-3 py-2">
          <span>
            {est.toSend}人に求人きっぷを送ります（{est.toSend}通を使います）。送ったら取り消せません。送りますか？
          </span>
          <button onClick={send} disabled={sending} className="rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50">
            {sending ? '送っています…' : `${est.toSend}人に送る`}
          </button>
          <button onClick={() => setConfirming(false)} disabled={sending} className="rounded-lg px-3 py-2 font-semibold text-ink-2 hover:underline">
            やめる
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setConfirming(true)}
            disabled={!canSend}
            className="rounded-lg bg-brand px-4 py-2.5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            今すぐ送る（確認へ）
          </button>
          <button onClick={load} className="rounded-lg border border-line-strong bg-paper px-4 py-2.5 font-semibold text-ink hover:bg-surface">
            人数を数え直す
          </button>
        </div>
      )}
      <p className="text-xs text-ink-3">送る相手は「このライブに入場した人で、お知らせを止めていない人」だけです。年齢などでは絞りません。同じ人には1回だけ送ります。</p>
    </div>
  );
}
