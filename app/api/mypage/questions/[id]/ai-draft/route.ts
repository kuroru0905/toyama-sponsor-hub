import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError, requireUserEmail } from '@/lib/sponsorCoupons';
import { contentOf, isUuid, ownCorporateSponsor } from '@/lib/jobPostings';
import { AiUnavailableError, aiRateLimit } from '@/lib/ai';
import { draftAnswer, jobTextForQa } from '@/lib/jobQuestions';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

// 企業：質問への回答の下書きをAIが作る（保存はしない。求人に書かれていないことは作らない）
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const email = await requireUserEmail(req);
    if (!isUuid(params.id)) throw new HttpError(404, '質問が見つかりません');
    const parsed: unknown = await req.json().catch(() => null);
    const body = (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}) as Record<string, unknown>;
    const sponsor = await ownCorporateSponsor(email, body.sponsorId);
    if (!aiRateLimit(`qa-draft:${sponsor.id}`, 20)) throw new HttpError(429, '回答の下書きは1時間に20回までです。少し時間をおいてください');

    const { data: q } = await supabaseAdmin
      .from('job_questions')
      .select('id, question, status, job_postings!inner(id, sponsor_id, title, employment_type, description, location, wage, working_hours, holidays, requirements)')
      .eq('id', params.id)
      .maybeSingle();
    const jp = q ? ((Array.isArray(q.job_postings) ? q.job_postings[0] : q.job_postings) as Record<string, unknown>) : null;
    if (!q || !jp || jp.sponsor_id !== sponsor.id) throw new HttpError(404, '質問が見つかりません');
    if (q.status !== 'awaiting_answer' && q.status !== 'answer_review') throw new HttpError(409, 'この質問には、いまは回答できません');

    const draft = await draftAnswer(jobTextForQa(contentOf(jp)), q.question as string);
    return NextResponse.json(draft);
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof AiUnavailableError) return NextResponse.json({ error: `AIの下書きを作れませんでした（${err.message}）` }, { status: 503 });
    console.error('/api/mypage/questions/[id]/ai-draft error:', err);
    return NextResponse.json({ error: 'AIの下書きを作れませんでした。時間をおいてもう一度お試しください' }, { status: 500 });
  }
}
