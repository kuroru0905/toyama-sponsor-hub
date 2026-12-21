import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError, requireUserEmail } from '@/lib/sponsorCoupons';
import { corporateFollowEnd, isUuid, missingFields, ownCorporateSponsor, parseJobContent } from '@/lib/jobPostings';
import { AiUnavailableError, aiRateLimit } from '@/lib/ai';
import { CHECK_LABEL, runJobReview } from '@/lib/aiReview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

// 申請前チェック：入力中の求人をAIが確かめる（保存はしない。公開するかは運営が決める）
export async function POST(req: NextRequest) {
  try {
    const email = await requireUserEmail(req);
    const parsed: unknown = await req.json().catch(() => null);
    const body = (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}) as Record<string, unknown>;
    const sponsor = await ownCorporateSponsor(email, body.sponsorId);
    if (!(await corporateFollowEnd(sponsor.id))) throw new HttpError(403, '求人の作成・編集は、企業協賛の契約中（フォロー期間中）だけできます');
    if (!aiRateLimit(`check:${sponsor.id}`, 20)) throw new HttpError(429, '申請前チェックは1時間に20回までです。少し時間をおいてください');

    // 画面の入力内容を、保存のときと同じルールで確かめる（年齢の条件などはここで止まる）
    const content = await parseJobContent(body);
    // 自社の求人のIDが来ていれば、判定を記録に残す
    let targetId: string | null = null;
    if (isUuid(body.jobId)) {
      const { data } = await supabaseAdmin.from('job_postings').select('id').eq('id', body.jobId).eq('sponsor_id', sponsor.id).maybeSingle();
      targetId = (data?.id as string | undefined) ?? null;
    }
    const result = await runJobReview(content, 'pre_check', targetId);
    return NextResponse.json({
      verdict: result.verdict,
      items: result.items.map((i) => ({ ...i, label: CHECK_LABEL[i.check] })),
      missing: missingFields(content),
    });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof AiUnavailableError) return NextResponse.json({ error: `AIのチェックができませんでした（${err.message}）` }, { status: 503 });
    console.error('/api/mypage/jobs/ai-check error:', err);
    return NextResponse.json({ error: 'AIのチェックができませんでした。時間をおいてもう一度お試しください' }, { status: 500 });
  }
}
