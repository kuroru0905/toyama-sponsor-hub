import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdminEmail } from '@/lib/adminAuth';
import { HttpError } from '@/lib/sponsorCoupons';
import { LOGO_BUCKET } from '@/lib/partnerBanner';
import { normalizeWebsiteUrl, WebsiteUrlError } from '@/lib/websiteUrl';

export const dynamic = 'force-dynamic';

function fail(err: unknown) {
  if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error('/api/admin/banner-extras/[id] error:', err);
  return NextResponse.json({ error: 'サーバーエラーが発生しました' }, { status: 500 });
}

function checkId(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, '見つかりません');
}

// 表示のON・OFF（isActive）と、ロゴを押したときに開くホームページ（websiteUrl、空ならリンクなし）。送られてきた項目だけ変える
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    await requireAdminEmail(req);
    checkId(params.id);
    const parsed: unknown = await req.json().catch(() => null);
    const body = (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}) as { isActive?: unknown; websiteUrl?: unknown };
    const update: { is_active?: boolean; website_url?: string | null } = {};
    if ('isActive' in body) {
      if (typeof body.isActive !== 'boolean') throw new HttpError(400, '表示のON・OFFを指定してください');
      update.is_active = body.isActive;
    }
    if ('websiteUrl' in body) {
      try {
        update.website_url = normalizeWebsiteUrl(body.websiteUrl);
      } catch (e) {
        if (e instanceof WebsiteUrlError) throw new HttpError(400, e.message);
        throw e;
      }
    }
    if (Object.keys(update).length === 0) throw new HttpError(400, '変える内容を指定してください');
    const { data, error } = await supabaseAdmin
      .from('partner_banner_extras')
      .update(update)
      .eq('id', params.id)
      .select('id, website_url')
      .maybeSingle();
    if (error) throw new HttpError(500, '更新に失敗しました');
    if (!data) throw new HttpError(404, '見つかりません');
    return NextResponse.json({ ok: true, websiteUrl: data.website_url ?? null });
  } catch (err) {
    return fail(err);
  }
}

// 削除（ロゴの画像も消す）
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    await requireAdminEmail(req);
    checkId(params.id);
    const { data, error } = await supabaseAdmin.from('partner_banner_extras').delete().eq('id', params.id).select('logo_path').maybeSingle();
    if (error) throw new HttpError(500, '削除に失敗しました');
    if (!data) throw new HttpError(404, '見つかりません');
    if (data.logo_path) await supabaseAdmin.storage.from(LOGO_BUCKET).remove([data.logo_path]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
