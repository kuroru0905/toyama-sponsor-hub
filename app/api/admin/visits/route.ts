import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError } from '@/lib/sponsorCoupons';
import { requireAdminEmail } from '@/lib/adminAuth';
import { errorJson } from '@/lib/adminValidation';
import { latestReviews } from '@/lib/aiReview';
import { aiEnabled } from '@/lib/ai';
import { visitHash, type VisitRow } from '@/lib/workplaceVisits';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// 運営：見学きっぷの一覧（下書きは出さない）。AIの判定つき
export async function GET(req: NextRequest) {
  try {
    await requireAdminEmail(req);
    const { data, error } = await supabaseAdmin
      .from('workplace_visits')
      .select('*, sponsors(display_name)')
      .neq('status', 'draft')
      .order('submitted_at', { ascending: false })
      .limit(300);
    if (error) throw new HttpError(500, '見学きっぷを読み込めませんでした');
    const rows = data ?? [];
    const reviews = await latestReviews(rows.map((r) => r.id as string), 'workplace_visit');
    return NextResponse.json({
      ai: aiEnabled(),
      visits: rows.map(({ sponsors, ...v }) => {
        const sp = (Array.isArray(sponsors) ? sponsors[0] : sponsors) as { display_name?: string } | null;
        const r = reviews[v.id as string];
        return {
          ...v,
          company: sp?.display_name ?? '',
          // いまの内容に対する判定だけ出す
          ai_review: r && r.source_hash === visitHash(v as unknown as VisitRow) ? { verdict: r.verdict, items: r.items } : null,
        };
      }),
    });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}
