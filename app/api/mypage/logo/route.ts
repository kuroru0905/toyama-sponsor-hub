import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError, requireUserEmail } from '@/lib/sponsorCoupons';
import { LOGO_BUCKET, logoPublicUrl } from '@/lib/partnerBanner';
import { cleanName, readLogoFile } from '@/lib/logoImage';
import { normalizeWebsiteUrl, WebsiteUrlError } from '@/lib/websiteUrl';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const BANNER_TIERS = ['corporate', 'store']; // 横スクロールに出るのは企業・店舗枠だけ
const LOGO_TIERS = BANNER_TIERS;

function handleError(err: unknown) {
  if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error('/api/mypage/logo error:', err);
  return NextResponse.json({ error: 'サーバーエラーが発生しました' }, { status: 500 });
}

// 自分の契約（企業・店舗）か確かめる
async function ownSponsor(req: NextRequest) {
  const email = await requireUserEmail(req);
  const sponsorId = req.nextUrl.searchParams.get('sponsorId') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(sponsorId)) throw new HttpError(400, '対象の契約が指定されていません');
  const { data, error } = await supabaseAdmin
    .from('sponsors')
    .select('id, tier, status, display_name, banner_name, logo_path, website_url, is_public')
    .eq('id', sponsorId)
    .eq('email', email)
    .maybeSingle();
  if (error) throw new HttpError(500, 'データの取得に失敗しました');
  if (!data) throw new HttpError(403, '権限がありません');
  if (BANNER_TIERS.indexOf(data.tier) === -1) throw new HttpError(403, '権限がありません');
  return data;
}

// 今の掲示内容
export async function GET(req: NextRequest) {
  try {
    const s = await ownSponsor(req);
    return NextResponse.json({
      bannerName: s.banner_name ?? '',
      websiteUrl: s.website_url ?? '',
      displayName: s.display_name,
      logoAllowed: LOGO_TIERS.indexOf(s.tier) !== -1,
      logoUrl: LOGO_TIERS.indexOf(s.tier) !== -1 ? logoPublicUrl(s.logo_path) : null,
      isPublic: s.is_public,
      isActive: s.status === 'active',
    });
  } catch (err) {
    return handleError(err);
  }
}

// ロゴ画像を登録（PNG・JPEG・WebP、1MBまで）。前のロゴは消す
export async function POST(req: NextRequest) {
  try {
    const s = await ownSponsor(req);
    if (LOGO_TIERS.indexOf(s.tier) === -1) throw new HttpError(403, 'ファンサポーター枠は名前での掲示になります（ロゴは企業・店舗枠の特典です）');
    const kind = await readLogoFile(req);
    const buf = kind.buf;

    const path = `${s.id}/${randomBytes(8).toString('hex')}.${kind.ext}`;
    const { error: upError } = await supabaseAdmin.storage
      .from(LOGO_BUCKET)
      .upload(path, buf, { contentType: kind.mime, cacheControl: '31536000', upsert: false });
    if (upError) throw new HttpError(500, 'ロゴの保存に失敗しました');

    const { error } = await supabaseAdmin.from('sponsors').update({ logo_path: path }).eq('id', s.id);
    if (error) {
      await supabaseAdmin.storage.from(LOGO_BUCKET).remove([path]);
      throw new HttpError(500, 'ロゴの保存に失敗しました');
    }
    if (s.logo_path) await supabaseAdmin.storage.from(LOGO_BUCKET).remove([s.logo_path]);
    return NextResponse.json({ logoUrl: logoPublicUrl(path) });
  } catch (err) {
    return handleError(err);
  }
}

// 掲示する名前・ホームページのURLを保存（送られてきた項目だけ。名前は空なら掲載名、URLは空ならリンクなし）
export async function PATCH(req: NextRequest) {
  try {
    const s = await ownSponsor(req);
    const parsed: unknown = await req.json().catch(() => null);
    const body = (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}) as { bannerName?: unknown; websiteUrl?: unknown };
    const update: { banner_name?: string | null; website_url?: string | null } = {};
    const out: { bannerName?: string; websiteUrl?: string } = {};
    if ('bannerName' in body) {
      const raw = cleanName(body.bannerName);
      if (raw.length > 40) throw new HttpError(400, '掲示する名前は40文字以内で入力してください');
      update.banner_name = raw || null;
      out.bannerName = raw;
    }
    if ('websiteUrl' in body) {
      try {
        const url = normalizeWebsiteUrl(body.websiteUrl);
        update.website_url = url;
        out.websiteUrl = url ?? '';
      } catch (e) {
        if (e instanceof WebsiteUrlError) throw new HttpError(400, e.message);
        throw e;
      }
    }
    if (Object.keys(update).length === 0) throw new HttpError(400, '保存する内容がありません');
    const { error } = await supabaseAdmin.from('sponsors').update(update).eq('id', s.id);
    if (error) throw new HttpError(500, '保存に失敗しました');
    return NextResponse.json(out);
  } catch (err) {
    return handleError(err);
  }
}

// ロゴを外す（名前で掲示する）
export async function DELETE(req: NextRequest) {
  try {
    const s = await ownSponsor(req);
    if (s.logo_path) {
      await supabaseAdmin.storage.from(LOGO_BUCKET).remove([s.logo_path]);
      await supabaseAdmin.from('sponsors').update({ logo_path: null }).eq('id', s.id);
    }
    return NextResponse.json({ logoUrl: null });
  } catch (err) {
    return handleError(err);
  }
}
