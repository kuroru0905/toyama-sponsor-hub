import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError } from '@/lib/sponsorCoupons';
import { requireAdminEmail } from '@/lib/adminAuth';
import { errorJson } from '@/lib/adminValidation';
import { isUuid } from '@/lib/jobPostings';

export const dynamic = 'force-dynamic';

const nameOf = (v: unknown) => {
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim() : '';
  if (!s) throw new HttpError(400, 'ジャンル名を入力してください');
  if (s.length > 30) throw new HttpError(400, 'ジャンル名は30文字以内で入力してください');
  return s;
};

// ジャンルを足す（最後に付く）
export async function POST(req: NextRequest) {
  try {
    await requireAdminEmail(req);
    const body = (await req.json().catch(() => ({}))) as { name?: unknown };
    const name = nameOf(body.name);
    const { data: last } = await supabaseAdmin.from('job_genres').select('sort_order').order('sort_order', { ascending: false }).limit(1);
    const sort = ((last?.[0]?.sort_order as number | undefined) ?? 0) + 10;
    const { error } = await supabaseAdmin.from('job_genres').insert({ name, sort_order: sort });
    if (error) throw new HttpError(error.code === '23505' ? 409 : 500, error.code === '23505' ? '同じ名前のジャンルがあります' : '追加できませんでした');
    return NextResponse.json({ ok: true });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}

// 変える：{ id, name?, isActive? } か、並べ替え { order: [id, ...] }
export async function PATCH(req: NextRequest) {
  try {
    await requireAdminEmail(req);
    const body = (await req.json().catch(() => ({}))) as { id?: unknown; name?: unknown; isActive?: unknown; order?: unknown };
    if (Array.isArray(body.order)) {
      const ids = body.order;
      if (ids.length === 0 || ids.length > 100 || !ids.every(isUuid) || new Set(ids).size !== ids.length) throw new HttpError(400, '並び順が正しくありません');
      const { data: all } = await supabaseAdmin.from('job_genres').select('id');
      const known = new Set((all ?? []).map((g) => g.id as string));
      if (known.size !== ids.length || !ids.every((id) => known.has(id))) throw new HttpError(409, 'ジャンルが変わりました。読み込み直してから並べてください');
      for (let i = 0; i < ids.length; i++) {
        const { error } = await supabaseAdmin.from('job_genres').update({ sort_order: (i + 1) * 10 }).eq('id', ids[i]);
        if (error) throw new HttpError(500, '並び順を保存できませんでした');
      }
      return NextResponse.json({ ok: true });
    }
    if (!isUuid(body.id)) throw new HttpError(400, 'ジャンルを指定してください');
    const update: Record<string, unknown> = {};
    if (body.name !== undefined) update.name = nameOf(body.name);
    if (body.isActive !== undefined) {
      if (typeof body.isActive !== 'boolean') throw new HttpError(400, '表示・非表示を指定してください');
      update.is_active = body.isActive;
    }
    if (Object.keys(update).length === 0) throw new HttpError(400, '変える内容がありません');
    const { data, error } = await supabaseAdmin.from('job_genres').update(update).eq('id', body.id).select('id').maybeSingle();
    if (error) throw new HttpError(error.code === '23505' ? 409 : 500, error.code === '23505' ? '同じ名前のジャンルがあります' : '保存できませんでした');
    if (!data) throw new HttpError(404, 'ジャンルが見つかりません');
    return NextResponse.json({ ok: true });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}
