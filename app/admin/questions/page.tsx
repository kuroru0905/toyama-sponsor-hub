'use client';

// 管理画面：ききたいこと（匿名Q&A）
// ・質問はAIが先にふるい分ける。問題なしなら企業へ自動で渡る。要確認・NG・AIがオフのときは、ここで運営が確かめる
// ・企業の回答は、運営（しゅーま）が確かめてから公開する。AIの判定は参考。公開・差し戻しは人が決める
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAdmin } from '../AdminShell';
import { Badge, Button, Field, Notice } from '@/components/ui';

type AiLevel = 'ok' | 'needs_check' | 'ng';
type AiCheck = { level: AiLevel; message: string; quote: string };
type Question = {
  id: string;
  posting_id: string;
  posting_title: string;
  company: string;
  question: string;
  answer: string | null;
  status: 'question_review' | 'awaiting_answer' | 'answer_review' | 'published' | 'rejected' | 'hidden';
  admin_note: string | null;
  created_at: string;
  answered_at: string | null;
  published_at: string | null;
  ai_question: AiCheck | null;
  ai_answer: AiCheck | null;
};
type Tab = 'question_review' | 'answer_review' | 'all';

const AI_LEVEL: Record<AiLevel, { label: string; tone: 'ok' | 'warn' | 'danger' }> = {
  ok: { label: '問題なし', tone: 'ok' },
  needs_check: { label: '要確認', tone: 'warn' },
  ng: { label: 'NG', tone: 'danger' },
};
const STATUS: Record<Question['status'], { label: string; tone: 'neutral' | 'info' | 'ok' | 'warn' | 'danger' }> = {
  question_review: { label: '質問の確認待ち', tone: 'warn' },
  awaiting_answer: { label: '企業の回答待ち', tone: 'info' },
  answer_review: { label: '回答の確認待ち', tone: 'warn' },
  published: { label: '公開中', tone: 'ok' },
  rejected: { label: '載せない', tone: 'neutral' },
  hidden: { label: '取り下げ', tone: 'neutral' },
};

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

function AiBox({ title, check, enabled }: { title: string; check: AiCheck | null; enabled: boolean }) {
  return (
    <div className={`rounded-ctl border border-line p-3 text-sm ${check?.level === 'ng' ? 'bg-danger-soft' : check?.level === 'needs_check' ? 'bg-warn-soft' : ''}`}>
      <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
        {title}
        {check && <Badge tone={AI_LEVEL[check.level].tone}>{AI_LEVEL[check.level].label}</Badge>}
      </p>
      {check ? (
        <>
          <p className="mt-1 text-ink">{check.message}</p>
          {check.quote && <p className="mt-1 border-l-2 border-line-strong pl-2 text-xs text-ink-2">「{check.quote}」</p>}
        </>
      ) : (
        <p className="mt-1 text-ink-2">{enabled ? 'まだAIの判定がありません（画面を最新にすると作ります）。' : 'AIはオフです（APIキーが未設定）。'}</p>
      )}
    </div>
  );
}

export default function AdminQuestionsPage() {
  const { token } = useAdmin();
  const auth = useMemo(() => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }), [token]);
  const [tab, setTab] = useState<Tab>('question_review');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/questions', { headers: auth, cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || '読み込めませんでした');
      setQuestions(j.questions ?? []);
      setAiEnabled(!!j.ai);
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : '読み込めませんでした' });
    } finally {
      setLoading(false);
    }
  }, [token, auth]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (q: Question, action: string, note?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/questions/${q.id}`, { method: 'POST', headers: auth, body: JSON.stringify({ action, note }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'うまくいきませんでした');
      setMsg({ tone: 'ok', text: j.message || '保存しました' });
      await load();
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : 'うまくいきませんでした' });
    } finally {
      setBusy(false);
    }
  };

  const qReview = questions.filter((q) => q.status === 'question_review');
  const aReview = questions.filter((q) => q.status === 'answer_review');
  const list = tab === 'question_review' ? qReview : tab === 'answer_review' ? aReview : questions;
  const tabs: { id: Tab; label: string }[] = [
    { id: 'question_review', label: `質問の確認（${qReview.length}）` },
    { id: 'answer_review', label: `回答の確認（${aReview.length}）` },
    { id: 'all', label: `すべて（${questions.length}）` },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink sm:text-2xl">ききたいこと（匿名Q&amp;A）</h1>
          <p className="mt-1 text-sm text-ink-2">
            若者が求人に匿名で送った質問と、企業の回答です。質問はAIが問題なしと判定すると企業に渡ります。回答は、ここで確かめてから公開します。
          </p>
          <p className="mt-1 text-xs text-ink-2">{aiEnabled ? 'AIのふるい分け：オン' : 'AIのふるい分け：オフ（APIキーが未設定。質問はすべてここで確かめます）'}</p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-paper px-3 py-2 text-sm text-ink hover:bg-surface"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          最新にする
        </button>
      </div>

      <div role="tablist" aria-label="ききたいことの画面" className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-full border px-4 py-2 text-sm font-semibold ${tab === t.id ? 'border-brand bg-brand text-white' : 'border-line-strong bg-paper text-ink hover:bg-surface'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {loading && questions.length === 0 && <p className="text-sm text-ink-2">読み込み中…</p>}
      {!loading && list.length === 0 && <p className="text-sm text-ink-2">ここに出る質問はありません。</p>}

      <section className="space-y-3">
        {list.map((q) => (
          <article key={q.id} className="space-y-3 rounded-panel bg-paper p-5 shadow-card">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS[q.status].tone}>{STATUS[q.status].label}</Badge>
              <span className="text-xs text-ink-2">質問 {fmt(q.created_at)}</span>
              {q.answered_at && <span className="text-xs text-ink-2">回答 {fmt(q.answered_at)}</span>}
              {q.published_at && <span className="text-xs text-ink-2">公開 {fmt(q.published_at)}</span>}
            </div>
            <p className="text-sm text-ink-2">
              求人：{q.company}「{q.posting_title}」
            </p>
            <div>
              <p className="text-xs font-semibold text-ink-2">質問（匿名）</p>
              <p className="mt-1 whitespace-pre-wrap text-[15px] text-ink">{q.question}</p>
            </div>
            {(q.status === 'question_review' || tab === 'all') && <AiBox title="AIのふるい分け" check={q.ai_question} enabled={aiEnabled} />}

            {q.answer && (
              <div>
                <p className="text-xs font-semibold text-ink-2">{q.company}の回答</p>
                <p className="mt-1 whitespace-pre-wrap text-[15px] text-ink">{q.answer}</p>
              </div>
            )}
            {q.answer && (q.status === 'answer_review' || tab === 'all') && <AiBox title="AIの回答チェック" check={q.ai_answer} enabled={aiEnabled} />}
            {q.admin_note && q.status === 'awaiting_answer' && <Notice tone="warn">差し戻した理由：{q.admin_note}</Notice>}

            {q.status === 'question_review' && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy} onClick={() => act(q, 'approve_question')}>
                  企業に渡す
                </Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => act(q, 'reject_question')}>
                  載せない
                </Button>
              </div>
            )}

            {q.status === 'answer_review' && (
              <div className="space-y-3">
                <p className="text-xs text-ink-2">
                  確かめること：質問に答えているか／求人の条件と食い違いがないか／年齢・性別などで絞る表現や個人が分かる情報がないか
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={busy} onClick={() => act(q, 'publish')}>
                    確かめたので公開する
                  </Button>
                </div>
                <Field htmlFor={`note-${q.id}`} label="差し戻す理由" hint="企業のマイページとメールに出ます">
                  <textarea
                    id={`note-${q.id}`}
                    className="field-input min-h-[80px]"
                    maxLength={1000}
                    value={notes[q.id] ?? ''}
                    onChange={(e) => setNotes({ ...notes, [q.id]: e.target.value })}
                  />
                </Field>
                <Button size="sm" variant="secondary" disabled={busy || !(notes[q.id] ?? '').trim()} onClick={() => act(q, 'send_back', notes[q.id])}>
                  企業に差し戻す
                </Button>
              </div>
            )}

            {q.status === 'published' && (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => act(q, 'hide')}>
                公開をやめる
              </Button>
            )}
          </article>
        ))}
      </section>
    </div>
  );
}
