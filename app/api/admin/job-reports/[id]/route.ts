import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError } from '@/lib/sponsorCoupons';
import { requireAdminEmail } from '@/lib/adminAuth';
import { errorJson } from '@/lib/adminValidation';
import { isUuid } from '@/lib/jobPostings';

export const dynamic = 'force-dynamic';

// 「内容が違う」の知らせを対応済み／未対応にする
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    await requireAdminEmail(req);
    if (!isUuid(params.id)) throw new HttpError(404, '見つかりません');
    const body = (await req.json().catch(() => ({}))) as { status?: unknown };
    if (body.status !== 'open' && body.status !== 'resolved') throw new HttpError(400, '状態を指定してください');
    const { data, error } = await supabaseAdmin.from('job_posting_reports').update({ status: body.status }).eq('id', params.id).select('id').maybeSingle();
    if (error) throw new HttpError(500, '保存できませんでした');
    if (!data) throw new HttpError(404, '見つかりません');
    return NextResponse.json({ ok: true });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}
