import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError, requireUserEmail } from '@/lib/sponsorCoupons';
import { corporateFollowEnd, endOfDayJst, jobImageUrl, ownCorporateSponsor, parseJobContent, resolveExpiry } from '@/lib/jobPostings';
import { jobStats } from '@/lib/jobStats';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_OPEN_POSTINGS = 20; // 1社あたり（掲載終了を除く）

function handleError(err: unknown) {
  if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error('/api/mypage/jobs error:', err);
  return NextResponse.json({ error: 'サーバーエラーが発生しました' }, { status: 500 });
}

// 自社の求人一覧（集計つき）とジャンル ?sponsorId=...
export async function GET(req: NextRequest) {
  try {
    const email = await requireUserEmail(req);
    const sponsor = await ownCorporateSponsor(email, req.nextUrl.searchParams.get('sponsorId'));
    const followEnd = await corporateFollowEnd(sponsor.id);

    const [genres, postings] = await Promise.all([
      supabaseAdmin.from('job_genres').select('id, name, sort_order, is_active').order('sort_order').order('name'),
      supabaseAdmin
        .from('job_postings')
        .select('*')
        .eq('sponsor_id', sponsor.id)
        .order('created_at', { ascending: false }),
    ]);
    if (genres.error || postings.error) throw new HttpError(500, '求人を読み込めませんでした');

    const rows = postings.data ?? [];
    const stats = await jobStats(rows.map((p) => p.id as string));
    return NextResponse.json({
      canPost: followEnd !== null,
      followEnd,
      genres: genres.data ?? [],
      postings: rows.map((p) => ({
        ...p,
        image_url: jobImageUrl(p.image_path as string | null),
        pending_image_url: jobImageUrl((p.pending_changes as { image_path?: string | null } | null)?.image_path ?? null),
        stats: stats[p.id as string],
      })),
    });
  } catch (err) {
    return handleError(err);
  }
}

// 新しい求人を下書きで作る
export async function POST(req: NextRequest) {
  try {
    const email = await requireUserEmail(req);
    const parsed: unknown = await req.json().catch(() => null);
    const body = (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}) as Record<string, unknown>;
    const sponsor = await ownCorporateSponsor(email, body.sponsorId);
    const followEnd = await corporateFollowEnd(sponsor.id);
    if (!followEnd) throw new HttpError(403, '求人を出せるのは、企業協賛の契約中（フォロー期間中）だけです');

    const { count } = await supabaseAdmin
      .from('job_postings')
      .select('id', { count: 'exact', head: true })
      .eq('sponsor_id', sponsor.id)
      .neq('status', 'closed');
    if ((count ?? 0) >= MAX_OPEN_POSTINGS) throw new HttpError(400, `掲載終了していない求人は${MAX_OPEN_POSTINGS}件までです`);

    const content = await parseJobContent(body);
    const expiry = resolveExpiry(body.expiresDate, followEnd);
    const { data, error } = await supabaseAdmin
      .from('job_postings')
      .insert({ ...content, sponsor_id: sponsor.id, status: 'draft', expires_at: endOfDayJst(expiry) })
      .select('id')
      .single();
    if (error || !data) throw new HttpError(500, '下書きを保存できませんでした');
    return NextResponse.json({ id: data.id });
  } catch (err) {
    return handleError(err);
  }
}
