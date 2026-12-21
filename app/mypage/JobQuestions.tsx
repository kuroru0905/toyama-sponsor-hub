'use client';

// マイページ「ききたいこと」：自社の求人に若者から届いた匿名の質問に回答する
// ・ここに出るのは、AIが問題なしと判定したか、運営が確かめた質問だけ
// ・回答は運営が確かめてから求人ページに公開される。差し戻されたら理由を見て直して送り直す
// ・AIで回答の下書きを作れる（求人に書いてあることだけを使う。欄に入れたあと必ず読んで直す）
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Notice, Section } from '@/components/ui';

type Q = {
  id: string;
  posting_id: string;
  posting_title: string;
  question: string;
  answer: string | null;
  status: 'awaiting_answer' | 'answer_review' | 'published' | 'hidden';
  admin_note: string | null;
  created_at: string;
  answered_at: string | null;
  published_at: string | null;
};
type Props = { sponsorId: string; accessToken: string };

const MAX = 2000;
const STATUS: Record<Q['status'], { label: string; tone: 'info' | 'warn' | 'ok' | 'neutral' }> = {
  awaiting_answer: { label: '回答待ち', tone: 'warn' },
  answer_review: { label: '運営が確認中', tone: 'info' },
  published: { label: '公開中', tone: 'ok' },
  hidden: { label: '公開を終了', tone: 'neutral' },
};
const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export default function JobQuestions({ sponsorId, accessToken }: Props) {
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<Q[]>([]);
  const [ai, setAi] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState<Record<string, string[]>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const auth = useMemo(() => ({ Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }), [accessToken]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/mypage/questions?sponsorId=${encodeURIComponent(sponsorId)}`, { headers: auth, cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || '質問を読み込めませんでした');
      setQuestions(j.questions ?? []);
      setAi(!!j.ai);
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : '質問を読み込めませんでした' });
    } finally {
      setLoading(false);
    }
  }, [sponsorId, auth]);

  useEffect(() => {
    load();
  }, [load]);

  const draftOf = (q: Q) => drafts[q.id] ?? (q.status === 'answer_review' || q.admin_note ? q.answer ?? '' : '');

  const aiDraft = async (q: Q) => {
    setBusyId(q.id);
    setMsg(null);
    try {
      const res = await fetch(`/api/mypage/questions/${q.id}/ai-draft`, { method: 'POST', headers: auth, body: JSON.stringify({ sponsorId }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'AIの下書きを作れませんでした');
      setDrafts({ ...drafts, [q.id]: j.answer ?? '' });
      setMissing({ ...missing, [q.id]: Array.isArray(j.missing) ? j.missing : [] });
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : 'AIの下書きを作れませんでした' });
    } finally {
      setBusyId(null);
    }
  };

  const send = async (q: Q) => {
    setBusyId(q.id);
    setMsg(null);
    try {
      const res = await fetch(`/api/mypage/questions/${q.id}`, { method: 'POST', headers: auth, body: JSON.stringify({ sponsorId, answer: draftOf(q) }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || '回答を送れませんでした');
      setMsg({ tone: 'ok', text: j.message || '回答を送りました' });
      const next = { ...drafts };
      delete next[q.id];
      setDrafts(next);
      await load();
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : '回答を送れませんでした' });
    } finally {
      setBusyId(null);
    }
  };

  const waiting = questions.filter((q) => q.status === 'awaiting_answer').length;

  return (
    <Section
      id="questions"
      title="ききたいこと"
      description="若者が求人ページから匿名で送った質問です。回答は運営が確かめてから求人ページに載り、だれでも読めます。質問した人の名前や連絡先は、まちきっぷも持っていません。"
    >
      {msg && <Notice tone={msg.tone} className="mb-4">{msg.text}</Notice>}
      {loading && <p className="text-sm text-ink-2">読み込み中…</p>}
      {!loading && questions.length === 0 && <p className="text-sm text-ink-2">まだ質問は届いていません。届いたらメールでお知らせします。</p>}
      {!loading && waiting > 0 && <p className="mb-3 text-sm font-semibold text-ink">回答待ちの質問が{waiting}件あります。</p>}

      <div className="space-y-3">
        {questions.map((q) => {
          const editable = q.status === 'awaiting_answer' || q.status === 'answer_review';
          const text = draftOf(q);
          const busy = busyId === q.id;
          return (
            <article key={q.id} className="space-y-3 rounded-ctl border border-line p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={STATUS[q.status].tone}>{STATUS[q.status].label}</Badge>
                <span className="text-xs text-ink-2">求人「{q.posting_title}」／{fmt(q.created_at)}</span>
              </div>
              <div>
                <p className="text-xs font-semibold text-ink-2">質問</p>
                <p className="mt-1 whitespace-pre-wrap text-[15px] text-ink">{q.question}</p>
              </div>
              {q.admin_note && q.status === 'awaiting_answer' && <Notice tone="warn" title="運営から直してほしい点">{q.admin_note}</Notice>}

              {!editable && q.answer && (
                <div>
                  <p className="text-xs font-semibold text-ink-2">回答</p>
                  <p className="mt-1 whitespace-pre-wrap text-[15px] text-ink">{q.answer}</p>
                </div>
              )}

              {editable && (
                <div className="space-y-2">
                  {q.status === 'answer_review' && <p className="text-sm text-ink-2">運営が確認中です。公開されるまでは、直して送り直せます。</p>}
                  <label htmlFor={`ans-${q.id}`} className="text-sm font-semibold text-ink">
                    回答
                  </label>
                  <textarea
                    id={`ans-${q.id}`}
                    className="field-input min-h-[120px]"
                    maxLength={MAX}
                    value={text}
                    onChange={(e) => setDrafts({ ...drafts, [q.id]: e.target.value })}
                    placeholder="高校生にも分かる言葉で書いてください。年齢・性別などで応募者を絞る書き方はできません。"
                  />
                  <p className="text-xs text-ink-2">
                    {text.length}／{MAX}文字
                  </p>
                  {missing[q.id]?.length ? (
                    <Notice tone="warn" title="AIの下書きに足りないこと（会社で書き足してください）">
                      <ul className="list-disc pl-5">
                        {missing[q.id].map((m, i) => (
                          <li key={i}>{m}</li>
                        ))}
                      </ul>
                    </Notice>
                  ) : null}
                  {drafts[q.id] !== undefined && missing[q.id] !== undefined && (
                    <p className="text-xs text-ink-2">AIの文章は間違えることがあります。送る前に必ず読んで直してください。</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => aiDraft(q)} disabled={busy || !ai}>
                      {busy ? '作っています…' : 'AIで回答の下書きを作る'}
                    </Button>
                    <Button size="sm" onClick={() => send(q)} disabled={busy || text.trim().length < 2}>
                      {q.status === 'answer_review' ? '直して送り直す' : '回答を送る（運営の確認へ）'}
                    </Button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </Section>
  );
}
