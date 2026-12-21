import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError, requireUserEmail } from '@/lib/sponsorCoupons';
import { ownCorporateSponsor } from '@/lib/jobPostings';
import { screenPendingQuestions } from '@/lib/jobQuestions';
import { aiEnabled } from '@/lib/ai';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

// 企業：自社の求人に届いた質問（ききたいこと）?sponsorId=...
// 運営の確認待ち・載せない質問は企業には見せない（AIが問題なしと判定したか、運営が確かめた質問だけ）
export async function GET(req: NextRequest) {
  try {
    const email = await requireUserEmail(req);
    const sponsor = await ownCorporateSponsor(email, req.nextUrl.searchParams.get('sponsorId'));
    const { data: posts, error: pErr } = await supabaseAdmin.from('job_postings').select('id, title').eq('sponsor_id', sponsor.id);
    if (pErr) throw new HttpError(500, '質問を読み込めませんでした');
    const ids = (posts ?? []).map((p) => p.id as string);
    if (ids.length === 0) return NextResponse.json({ questions: [], ai: aiEnabled() });

    // まだAIが見ていない質問があれば、ここで少しふるい分ける
    await screenPendingQuestions(ids, 3);

    const { data, error } = await supabaseAdmin
      .from('job_questions')
      .select('id, posting_id, question, answer, status, admin_note, created_at, answered_at, published_at')
      .in('posting_id', ids)
      .in('status', ['awaiting_answer', 'answer_review', 'published', 'hidden'])
      .order('created_at', { ascending: false })
      .limit(300);
    if (error) throw new HttpError(500, '質問を読み込めませんでした');
    const title = Object.fromEntries((posts ?? []).map((p) => [p.id as string, p.title as string]));
    return NextResponse.json({
      ai: aiEnabled(),
      questions: (data ?? []).map((q) => ({ ...q, posting_title: title[q.posting_id as string] ?? '' })),
    });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error('/api/mypage/questions error:', err);
    return NextResponse.json({ error: '質問を読み込めませんでした' }, { status: 500 });
  }
}
