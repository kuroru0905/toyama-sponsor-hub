import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError } from '@/lib/sponsorCoupons';
import { requireAdminEmail } from '@/lib/adminAuth';
import { errorJson } from '@/lib/adminValidation';
import { jobStats } from '@/lib/jobStats';
import { contentOf, jobImageUrl, type JobContent } from '@/lib/jobPostings';
import { CHECK_LABEL, latestReviews, reviewAgreement, reviewHash } from '@/lib/aiReview';
import { aiEnabled } from '@/lib/ai';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// 運営：求人の一覧（全ステータス）・ジャンル・「内容が違う」の知らせ・設定（届出番号）
export async function GET(req: NextRequest) {
  try {
    await requireAdminEmail(req);
    const [postings, genres, reports, settings] = await Promise.all([
      supabaseAdmin
        .from('job_postings')
        .select('*, sponsors(display_name, email, status)')
        .order('updated_at', { ascending: false }),
      supabaseAdmin.from('job_genres').select('*').order('sort_order').order('name'),
      supabaseAdmin
        .from('job_posting_reports')
        .select('id, posting_id, message, contact, status, created_at')
        .order('created_at', { ascending: false })
        .limit(200),
      supabaseAdmin.from('app_settings').select('key, value').in('key', ['job_info_provider_notice_no']),
    ]);
    if (postings.error || genres.error || reports.error || settings.error) throw new HttpError(500, '求人を読み込めませんでした');
    const stats = await jobStats((postings.data ?? []).map((p) => p.id as string));
    // 審査待ちの求人には、AIの判定（いちばん新しいもの）を付ける
    const inReview = (postings.data ?? []).filter((p) => p.status === 'pending' || (p.status === 'published' && p.revision_status === 'pending'));
    const [reviews, agreement] = await Promise.all([latestReviews(inReview.map((p) => p.id as string)), reviewAgreement()]);
    const s = Object.fromEntries((settings.data ?? []).map((r) => [r.key, r.value]));
    return NextResponse.json({
      postings: (postings.data ?? []).map((p) => {
        const sp = Array.isArray(p.sponsors) ? p.sponsors[0] : p.sponsors;
        const { sponsors: _omit, ...rest } = p as Record<string, unknown>;
        void _omit;
        return {
          ...rest,
          company: sp?.display_name ?? '',
          company_email: sp?.email ?? '',
          sponsor_status: sp?.status ?? '',
          image_url: jobImageUrl(p.image_path as string | null),
          pending_image_url: jobImageUrl((p.pending_changes as { image_path?: string | null } | null)?.image_path ?? null),
          stats: stats[p.id as string],
          ai_review: (() => {
            const r = reviews[p.id as string];
            if (!r) return null;
            const isRevision = p.status === 'published' && p.revision_status === 'pending' && p.pending_changes;
            const current = isRevision ? (p.pending_changes as JobContent) : contentOf(p as Record<string, unknown>);
            return {
              verdict: r.verdict,
              items: r.items.map((i) => ({ ...i, label: CHECK_LABEL[i.check] ?? i.check })),
              created_at: r.created_at,
              // 判定のあとに内容が変わっていたら true（古い判定）
              stale: r.source_hash !== reviewHash(current),
            };
          })(),
        };
      }),
      ai: { enabled: aiEnabled(), agreement },
      genres: genres.data ?? [],
      reports: reports.data ?? [],
      settings: { noticeNo: (s.job_info_provider_notice_no as string | null) ?? '' },
    });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}

// 設定の保存（届出番号。空なら表示しない）
export async function PATCH(req: NextRequest) {
  try {
    await requireAdminEmail(req);
    const body = (await req.json().catch(() => ({}))) as { noticeNo?: unknown };
    if (typeof body.noticeNo !== 'string') throw new HttpError(400, '届出番号を入力してください（表示しないなら空）');
    const v = body.noticeNo.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (v.length > 60) throw new HttpError(400, '届出番号は60文字以内で入力してください');
    const { error } = await supabaseAdmin
      .from('app_settings')
      .upsert({ key: 'job_info_provider_notice_no', value: v || null, updated_at: new Date().toISOString() });
    if (error) throw new HttpError(500, '保存できませんでした');
    return NextResponse.json({ noticeNo: v });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}
