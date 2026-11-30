import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdminEmail } from '@/lib/adminAuth';
import { HttpError } from '@/lib/sponsorCoupons';
import { getBannerPartners } from '@/lib/partnerBanner';

export const dynamic = 'force-dynamic';

function fail(err: unknown) {
  if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error('/api/admin/banner-order error:', err);
  return NextResponse.json({ error: 'サーバーエラーが発生しました' }, { status: 500 });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Kind = 'sponsor' | 'extra';
const keyOf = (kind: Kind, id: string) => `${kind}:${id.toLowerCase()}`;

// いま流れている順（一時保存を使わず、毎回データベースから最新を返す）
export async function GET(req: NextRequest) {
  try {
    await requireAdminEmail(req);
    const partners = await getBannerPartners();
    return NextResponse.json({ partners }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return fail(err);
  }
}

// 並び順の保存：items = [{ kind: 'sponsor' | 'extra', id }]（いま流れているもの全部を、並べたい順に）
export async function PUT(req: NextRequest) {
  try {
    await requireAdminEmail(req);
    const body = (await req.json().catch(() => null)) as { items?: unknown } | null;
    const raw = body?.items;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 200) throw new HttpError(400, '並び順の内容が正しくありません');

    const items: { kind: Kind; id: string }[] = [];
    const seen = new Set<string>();
    for (const it of raw) {
      const kind = (it as { kind?: unknown })?.kind;
      const id = (it as { id?: unknown })?.id;
      if ((kind !== 'sponsor' && kind !== 'extra') || typeof id !== 'string' || !UUID.test(id)) {
        throw new HttpError(400, '並び順の内容が正しくありません');
      }
      const k = keyOf(kind, id);
      if (seen.has(k)) throw new HttpError(400, '同じ掲示が2回入っています');
      seen.add(k);
      items.push({ kind, id: id.toLowerCase() });
    }

    // 並べている間に一覧が変わっていたら（協賛が始まった・終わった、掲示を足した など）保存しない
    const current = await getBannerPartners();
    const currentKeys = new Set(current.map((p) => keyOf(p.tier === 'extra' ? 'extra' : 'sponsor', p.id)));
    const same = currentKeys.size === seen.size && Array.from(seen).every((k) => currentKeys.has(k));
    if (!same) throw new HttpError(409, '流れている掲示が変わりました。「最新にする」を押してから、もう一度並べてください');

    const { error } = await supabaseAdmin.rpc('machikippu_set_banner_order', { items });
    if (error) throw new HttpError(500, '並び順の保存に失敗しました');
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
