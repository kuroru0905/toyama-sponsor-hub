import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError, requireUserEmail } from '@/lib/sponsorCoupons';
import { contentOf, isUuid, ownCorporateSponsor } from '@/lib/jobPostings';
import { ANSWER_MAX, checkAnswerOnSubmit, cleanAnswer, jobTextForQa } from '@/lib/jobQuestions';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

// 企業：質問に回答する。回答は運営（しゅーま）が確かめてから公開される
// 回答の確認待ちのあいだは、書き直して送り直せる
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const email = await requireUserEmail(req);
    if (!isUuid(params.id)) throw new HttpError(404, '質問が見つかりません');
    const parsed: unknown = await req.json().catch(() => null);
    const body = (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}) as Record<string, unknown>;
    const sponsor = await ownCorporateSponsor(email, body.sponsorId);

    const answer = cleanAnswer(body.answer);
    if (answer.length < 2) throw new HttpError(400, '回答を書いてください');
    if (answer.length > ANSWER_MAX) throw new HttpError(400, `回答は${ANSWER_MAX}文字以内で書いてください`);

    const { data: q } = await supabaseAdmin
      .from('job_questions')
      .select('id, question, status, job_postings!inner(id, sponsor_id, title, employment_type, description, location, wage, working_hours, holidays, requirements)')
      .eq('id', params.id)
      .maybeSingle();
    const jp = q ? ((Array.isArray(q.job_postings) ? q.job_postings[0] : q.job_postings) as Record<string, unknown>) : null;
    if (!q || !jp || jp.sponsor_id !== sponsor.id) throw new HttpError(404, '質問が見つかりません');
    if (q.status !== 'awaiting_answer' && q.status !== 'answer_review') throw new HttpError(409, 'この質問には、いまは回答できません');

    const now = new Date().toISOString();
    const { data: updated, error } = await supabaseAdmin
      .from('job_questions')
      .update({ answer, status: 'answer_review', answered_at: now, admin_note: null, updated_at: now })
      .eq('id', q.id)
      .in('status', ['awaiting_answer', 'answer_review'])
      .select('id');
    if (error) throw new HttpError(500, '回答を保存できませんでした');
    if (!updated || updated.length === 0) throw new HttpError(409, 'この質問には、いまは回答できません');

    await checkAnswerOnSubmit(q.id as string, jobTextForQa(contentOf(jp)), q.question as string, answer);
    return NextResponse.json({ ok: true, message: '回答を送りました。運営が確かめてから求人ページに載ります' });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error('/api/mypage/questions/[id] error:', err);
    return NextResponse.json({ error: '回答を保存できませんでした' }, { status: 500 });
  }
}
