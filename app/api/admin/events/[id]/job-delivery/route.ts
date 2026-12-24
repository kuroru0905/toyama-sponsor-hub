import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError } from '@/lib/sponsorCoupons';
import { requireAdminEmail } from '@/lib/adminAuth';
import { errorJson } from '@/lib/adminValidation';
import { dueAt, estimateDelivery, sendJobKippu } from '@/lib/jobDelivery';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const checkId = (id: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'イベントが見つかりません');
};

// 求人きっぷの送信予定数・送信状況（送る前の確認用）
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    await requireAdminEmail(req);
    checkId(params.id);
    const { data: ev, error } = await supabaseAdmin
      .from('live_events')
      .select('id, title, starts_at, ends_at, cancelled_at, job_delivery_enabled, job_delivery_timing, job_delivery_scheduled_at, job_delivery_sent_at, job_delivery_note')
      .eq('id', params.id)
      .maybeSingle();
    if (error) throw new HttpError(500, 'イベントを読み込めませんでした');
    if (!ev) throw new HttpError(404, 'イベントが見つかりません');
    const estimate = await estimateDelivery(ev.id);
    return NextResponse.json({ event: { ...ev, due_at: dueAt(ev) }, estimate }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}

// 手動で送る。body: { confirmCount }＝確認画面で見た「これから送る人数」。それより増えていたら送らずに確かめ直してもらう
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    await requireAdminEmail(req);
    checkId(params.id);
    const body = (await req.json().catch(() => ({}))) as { confirmCount?: unknown };
    const confirmed = Number(body.confirmCount);
    if (!Number.isInteger(confirmed) || confirmed < 0) throw new HttpError(400, '送信予定数を確認してから送ってください');
    const est = await estimateDelivery(params.id);
    if (est.toSend > confirmed) {
      throw new HttpError(409, `送る人数が増えています（確認時 ${confirmed}人 → 今 ${est.toSend}人）。もう一度確認してから送ってください`);
    }
    const result = await sendJobKippu(params.id, { manual: true });
    return NextResponse.json(result, { status: result.ok ? 200 : 409 });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}
