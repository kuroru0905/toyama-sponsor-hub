import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError } from '@/lib/sponsorCoupons';
import { requireAdminEmail } from '@/lib/adminAuth';
import { errorJson } from '@/lib/adminValidation';
import { answerHash, latestQaReviews, screenPendingQuestions } from '@/lib/jobQuestions';
import { aiEnabled } from '@/lib/ai';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

// 運営：ききたいこと（匿名Q&A）の一覧。AIの判定つき
export async function GET(req: NextRequest) {
  try {
    await requireAdminEmail(req);
    await screenPendingQuestions(null, 5);
    const { data, error } = await supabaseAdmin
      .from('job_questions')
      .select('id, posting_id, question, answer, status, admin_note, created_at, answered_at, published_at, job_postings(title, sponsors(display_name))')
      .order('created_at', { ascending: false })
      .limit(300);
    if (error) throw new HttpError(500, '質問を読み込めませんでした');
    const rows = data ?? [];
    const reviews = await latestQaReviews(rows.map((r) => r.id as string));
    return NextResponse.json({
      ai: aiEnabled(),
      questions: rows.map((r) => {
        const jp = (Array.isArray(r.job_postings) ? r.job_postings[0] : r.job_postings) as { title?: string; sponsors?: unknown } | null;
        const sp = (Array.isArray(jp?.sponsors) ? (jp?.sponsors as unknown[])[0] : jp?.sponsors) as { display_name?: string } | null;
        const rv = reviews[r.id as string] ?? {};
        const ans = rv.answer && rv.answer.hash === answerHash(r.answer as string | null) ? rv.answer : null;
        const { job_postings: _omit, ...rest } = r as Record<string, unknown>;
        void _omit;
        return {
          ...rest,
          posting_title: jp?.title ?? '',
          company: sp?.display_name ?? '',
          ai_question: rv.question ?? null,
          ai_answer: ans ? { level: ans.level, message: ans.message, quote: ans.quote } : null,
        };
      }),
    });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}
