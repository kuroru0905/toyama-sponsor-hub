import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError, requireUserEmail } from '@/lib/sponsorCoupons';
import { corporateFollowEnd, isUuid, ownCorporateSponsor } from '@/lib/jobPostings';
import { errorJson } from '@/lib/adminValidation';
import { adminEmails, sendMail } from '@/lib/mailer';
import { assertReady, assertSubmitRate, assertUnderLimit, parseVisitContent, runVisitReview, type VisitRow } from '@/lib/workplaceVisits';
import { VISIT_RULES, visitKindLabel } from '@/lib/visitRules';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
// 申請のときにAIの審査用の判定も作るので、少し長めに待つ
export const maxDuration = 60;

const ADMIN_URL = `${process.env.NEXT_PUBLIC_SITE_URL || 'https://toyama-sponsor-hub.vercel.app'}/admin/visits`;

async function context(req: NextRequest, id: string) {
  const email = await requireUserEmail(req);
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const sponsor = await ownCorporateSponsor(email, body.sponsorId);
  if (!isUuid(id)) throw new HttpError(404, '見学きっぷが見つかりません');
  // 自社のきっぷだけを読む（他社のきっぷは「見つかりません」）
  const { data, error } = await supabaseAdmin.from('workplace_visits').select('*').eq('id', id).eq('sponsor_id', sponsor.id).maybeSingle();
  if (error) throw new HttpError(500, '見学きっぷを読み込めませんでした');
  if (!data) throw new HttpError(404, '見学きっぷが見つかりません');
  return { body, sponsor, visit: data as VisitRow };
}

async function requireFollow(sponsorId: string): Promise<string> {
  const end = await corporateFollowEnd(sponsorId);
  if (!end) throw new HttpError(403, '見学きっぷの編集・申請は、企業協賛の契約中（フォロー期間中）だけできます');
  return end;
}

// 読んだあとに別の操作（運営の公開など）で変わっていたら、上書きしない
async function update(visit: VisitRow, patch: Record<string, unknown>) {
  const { data, error } = await supabaseAdmin
    .from('workplace_visits')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', visit.id)
    .eq('updated_at', visit.updated_at)
    .select('id');
  if (error) throw new HttpError(500, '保存できませんでした');
  if (!data || data.length === 0) throw new HttpError(409, '状態が変わっています。画面を読み込み直してください');
}

// 編集：保存すると下書きに戻る（申請し直して、審査が終わるとまた載る）
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const { body, sponsor, visit } = await context(req, params.id);
    await requireFollow(sponsor.id);
    if (visit.status === 'cancelled') throw new HttpError(409, '中止した見学きっぷは直せません。新しく作ってください');
    await update(visit, { ...parseVisitContent(body), status: 'draft', reject_reason: null, rules_confirmed_at: null });
    return NextResponse.json({
      ok: true,
      message:
        visit.status === 'published' || visit.status === 'pending'
          ? '保存して下書きに戻しました。「運営に申請」すると、もう一度審査されます。'
          : '保存しました。',
    });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}

// 操作：submit 運営に申請／cancel 中止（公開中のもの）／delete 削除（一度も公開していないもの）
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const { body, sponsor, visit } = await context(req, params.id);
    const now = new Date().toISOString();

    if (body.action === 'submit') {
      const followEnd = await requireFollow(sponsor.id);
      if (visit.status !== 'draft' && visit.status !== 'rejected') throw new HttpError(409, 'この見学きっぷは申請できる状態ではありません');
      const agreed = Array.isArray(body.rules) ? body.rules : [];
      if (!VISIT_RULES.every((_, i) => agreed[i] === true)) throw new HttpError(400, '「守ること」を全部確かめて、チェックを入れてください');
      assertReady(visit, followEnd);
      await assertUnderLimit(sponsor.id, visit.id);
      await assertSubmitRate(sponsor.id);
      await update(visit, { status: 'pending', submitted_at: now, rules_confirmed_at: now, reject_reason: null });
      await sendMail({
        to: adminEmails(),
        subject: `【見学きっぷの審査】${sponsor.display_name}「${visit.title}」`,
        text: [
          'スポンサーから見学きっぷの掲載申請がありました。',
          '',
          `会社：${sponsor.display_name}`,
          `種類：${visitKindLabel(visit.kind)}`,
          `タイトル：${visit.title}`,
          '',
          '管理画面で内容を確認して、公開または差し戻してください：',
          ADMIN_URL,
        ].join('\n'),
      });
      // AIの判定が作れなくても申請は止めない
      await runVisitReview(visit, visit.id).catch((e) => console.error('runVisitReview failed:', e));
      return NextResponse.json({ ok: true, message: '運営に申請しました。審査が終わると載ります（結果はこの画面とメールで分かります）。' });
    }

    if (body.action === 'cancel') {
      if (visit.status !== 'published') throw new HttpError(409, '公開中の見学きっぷではありません');
      await update(visit, { status: 'cancelled', cancelled_at: now });
      return NextResponse.json({ ok: true, message: '中止にしました。ページには「中止になりました」と出ます。申し込んだ方への連絡は、会社から直接お願いします。' });
    }

    if (body.action === 'delete') {
      if (visit.published_at || (visit.status !== 'draft' && visit.status !== 'rejected')) {
        throw new HttpError(409, '削除できるのは、一度も公開していない下書き・差し戻しだけです');
      }
      const { error } = await supabaseAdmin.from('workplace_visits').delete().eq('id', visit.id).eq('updated_at', visit.updated_at);
      if (error) throw new HttpError(500, '削除できませんでした');
      return NextResponse.json({ ok: true, message: '削除しました。' });
    }

    throw new HttpError(400, '操作が正しくありません');
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}
