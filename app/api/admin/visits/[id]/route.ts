import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError } from '@/lib/sponsorCoupons';
import { requireAdminEmail } from '@/lib/adminAuth';
import { errorJson } from '@/lib/adminValidation';
import { cleanText, corporateFollowEnd, isUuid } from '@/lib/jobPostings';
import { sendMail } from '@/lib/mailer';
import { recordAdminDecision } from '@/lib/aiReview';
import { AiUnavailableError } from '@/lib/ai';
import { assertReady, assertUnderLimit, runVisitReview, type VisitRow } from '@/lib/workplaceVisits';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const MYPAGE_URL = `${process.env.NEXT_PUBLIC_SITE_URL || 'https://toyama-sponsor-hub.vercel.app'}/mypage#visits`;
const STALE = '画面を開いたあとに内容が変わりました。「最新にする」を押して、もう一度確かめてください';

// 運営の操作：approve 公開／reject 差し戻し／cancel 中止／ai_review AIでもう一度チェック
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    await requireAdminEmail(req);
    if (!isUuid(params.id)) throw new HttpError(404, '見学きっぷが見つかりません');
    const body = (await req.json().catch(() => ({}))) as { action?: unknown; reason?: unknown; seenUpdatedAt?: unknown };
    const { data, error } = await supabaseAdmin.from('workplace_visits').select('*, sponsors(display_name, email)').eq('id', params.id).maybeSingle();
    if (error) throw new HttpError(500, '見学きっぷを読み込めませんでした');
    if (!data) throw new HttpError(404, '見学きっぷが見つかりません');
    const sp = (Array.isArray(data.sponsors) ? data.sponsors[0] : data.sponsors) as { display_name: string; email: string } | null;
    const visit = data as unknown as VisitRow;
    // 画面で見ていた内容のときだけ変える（開いたあとに企業が書き換えていたら止める）
    const seen = typeof body.seenUpdatedAt === 'string' ? body.seenUpdatedAt : '';
    const now = new Date().toISOString();

    const change = async (from: VisitRow['status'], patch: Record<string, unknown>) => {
      const { data: done, error: e } = await supabaseAdmin
        .from('workplace_visits')
        .update({ ...patch, updated_at: now })
        .eq('id', visit.id)
        .eq('status', from)
        .eq('updated_at', visit.updated_at)
        .select('id');
      if (e) throw new HttpError(500, '保存できませんでした');
      if (!done || done.length === 0) throw new HttpError(409, STALE);
    };
    const mail = async (subject: string, lines: string[]) => {
      if (!sp?.email) return;
      await sendMail({
        to: sp.email,
        subject,
        text: [`${sp.display_name} 様`, '', ...lines, '', `マイページ：${MYPAGE_URL}`, '', '――', 'まちきっぷ（運営：外山企画）'].join('\n'),
      });
    };
    const reason = () => {
      const s = cleanText(body.reason);
      if (!s) throw new HttpError(400, '理由を入力してください（企業のマイページとメールに出ます）');
      if (s.length > 1000) throw new HttpError(400, '理由は1000文字以内で入力してください');
      return s;
    };
    if (seen !== visit.updated_at) throw new HttpError(409, STALE);

    switch (body.action) {
      case 'approve': {
        if (visit.status !== 'pending') throw new HttpError(409, '審査中の見学きっぷではありません');
        const followEnd = await corporateFollowEnd(visit.sponsor_id);
        if (!followEnd) throw new HttpError(409, 'この企業は企業協賛のフォロー期間外のため公開できません');
        assertReady(visit, followEnd);
        await assertUnderLimit(visit.sponsor_id, visit.id);
        await change('pending', { status: 'published', published_at: now, reject_reason: null });
        await recordAdminDecision(visit.id, 'approved', 'workplace_visit');
        await mail(`【まちきっぷ】見学きっぷ「${visit.title}」を公開しました`, [`見学きっぷ「${visit.title}」の審査が終わり、公開しました。申し込みは、若者から御社の申込先へ直接届きます。`]);
        return NextResponse.json({ ok: true, message: '公開しました' });
      }
      case 'reject': {
        if (visit.status !== 'pending') throw new HttpError(409, '審査中の見学きっぷではありません');
        const why = reason();
        await change('pending', { status: 'rejected', reject_reason: why });
        await recordAdminDecision(visit.id, 'rejected', 'workplace_visit');
        await mail(`【まちきっぷ】見学きっぷ「${visit.title}」を差し戻しました`, [`見学きっぷ「${visit.title}」を差し戻しました。理由：`, why, '', 'マイページで内容を直して、もう一度申請してください。']);
        return NextResponse.json({ ok: true, message: '差し戻しました（企業にメールで知らせました）' });
      }
      case 'cancel': {
        if (visit.status !== 'published') throw new HttpError(409, '公開中の見学きっぷではありません');
        const why = reason();
        await change('published', { status: 'cancelled', cancelled_at: now, reject_reason: why });
        await mail(`【まちきっぷ】見学きっぷ「${visit.title}」を中止にしました`, [
          `運営が見学きっぷ「${visit.title}」を中止にしました。理由：`,
          why,
          '',
          'すでに申し込んだ方がいる場合は、御社から直接ご連絡をお願いします（まちきっぷは申し込んだ方の情報を持っていません）。',
        ]);
        return NextResponse.json({ ok: true, message: '中止にしました（企業にメールで知らせました）' });
      }
      case 'ai_review': {
        if (visit.status !== 'pending') throw new HttpError(409, '審査中の見学きっぷではありません');
        try {
          await runVisitReview(visit, visit.id);
        } catch (e) {
          if (e instanceof AiUnavailableError) throw new HttpError(503, `AIのチェックができませんでした（${e.message}）`);
          throw e;
        }
        return NextResponse.json({ ok: true, message: 'AIでもう一度チェックしました' });
      }
      default:
        throw new HttpError(400, '操作が正しくありません');
    }
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}
