import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError, requireUserEmail } from '@/lib/sponsorCoupons';
import { corporateFollowEnd, ownCorporateSponsor } from '@/lib/jobPostings';
import { errorJson } from '@/lib/adminValidation';
import { visitStats } from '@/lib/jobStats';
import { parseVisitContent } from '@/lib/workplaceVisits';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_DRAFTS = 20; // 1社あたり（まだ公開していないもの）

// 自社の見学きっぷの一覧（数の集計つき） ?sponsorId=...
export async function GET(req: NextRequest) {
  try {
    const email = await requireUserEmail(req);
    const sponsor = await ownCorporateSponsor(email, req.nextUrl.searchParams.get('sponsorId'));
    const [followEnd, res] = await Promise.all([
      corporateFollowEnd(sponsor.id),
      supabaseAdmin.from('workplace_visits').select('*').eq('sponsor_id', sponsor.id).order('created_at', { ascending: false }),
    ]);
    if (res.error) throw new HttpError(500, '見学きっぷを読み込めませんでした');
    const rows = res.data ?? [];
    const stats = await visitStats(rows.map((v) => v.id as string));
    return NextResponse.json({ followEnd, visits: rows.map((v) => ({ ...v, stats: stats[v.id as string] })) });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}

// 新しい見学きっぷを下書きで作る
export async function POST(req: NextRequest) {
  try {
    const email = await requireUserEmail(req);
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const sponsor = await ownCorporateSponsor(email, body.sponsorId);
    if (!(await corporateFollowEnd(sponsor.id))) throw new HttpError(403, '見学きっぷを出せるのは、企業協賛の契約中（フォロー期間中）だけです');
    const { count } = await supabaseAdmin
      .from('workplace_visits')
      .select('id', { count: 'exact', head: true })
      .eq('sponsor_id', sponsor.id)
      .in('status', ['draft', 'pending', 'rejected']);
    if ((count ?? 0) >= MAX_DRAFTS) throw new HttpError(400, `公開前の見学きっぷは${MAX_DRAFTS}件までです`);
    const { data, error } = await supabaseAdmin
      .from('workplace_visits')
      .insert({ ...parseVisitContent(body), sponsor_id: sponsor.id })
      .select('id')
      .single();
    if (error || !data) throw new HttpError(500, '下書きを保存できませんでした');
    return NextResponse.json({ id: data.id, message: '下書きを保存しました。内容がそろったら「運営に申請」を押してください。' });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}
