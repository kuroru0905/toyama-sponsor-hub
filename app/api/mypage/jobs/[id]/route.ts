import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError, requireUserEmail } from '@/lib/sponsorCoupons';
import {
  contentOf,
  corporateFollowEnd,
  discardPendingImage,
  endOfDayJst,
  isUuid,
  JobContent,
  missingFields,
  ownCorporateSponsor,
  parseJobContent,
  resolveExpiry,
} from '@/lib/jobPostings';
import { sendMail, adminEmails } from '@/lib/mailer';
import { reviewOnSubmit } from '@/lib/aiReview';
import { hitRateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
// 申請のときにAIの審査用の判定も作るので、少し長めに待つ
export const maxDuration = 60;

const ADMIN_JOBS_URL = `${process.env.NEXT_PUBLIC_SITE_URL || 'https://toyama-sponsor-hub.vercel.app'}/admin/jobs`;

function handleError(err: unknown) {
  if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error('/api/mypage/jobs/[id] error:', err);
  return NextResponse.json({ error: 'サーバーエラーが発生しました' }, { status: 500 });
}

async function readBody(req: NextRequest): Promise<Record<string, unknown>> {
  const parsed: unknown = await req.json().catch(() => null);
  return (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}) as Record<string, unknown>;
}

// 自社の求人だけを読む（他社の求人は「見つかりません」）
async function ownPosting(sponsorId: string, id: string) {
  if (!isUuid(id)) throw new HttpError(404, '求人が見つかりません');
  const { data, error } = await supabaseAdmin.from('job_postings').select('*').eq('id', id).eq('sponsor_id', sponsorId).maybeSingle();
  if (error) throw new HttpError(500, '求人を読み込めませんでした');
  if (!data) throw new HttpError(404, '求人が見つかりません');
  return data as Record<string, unknown> & { id: string; status: string; title: string; revision_status: string | null };
}

async function requireFollow(sponsorId: string): Promise<string> {
  const end = await corporateFollowEnd(sponsorId);
  if (!end) throw new HttpError(403, '求人の作成・編集は、企業協賛の契約中（フォロー期間中）だけできます');
  return end;
}

// 申請・審査中の書き換えのたびに運営へのメールやAIの審査が動くので、1社ごとに回数の上限をつける
const MAX_SUBMITS_PER_HOUR = 10;
async function assertSubmitRate(sponsorId: string) {
  if (!(await hitRateLimit(`job-submit:${sponsorId}`, MAX_SUBMITS_PER_HOUR, 3600)))
    throw new HttpError(429, `求人の申請と、審査中・公開中の求人の変更は、合わせて1時間に${MAX_SUBMITS_PER_HOUR}回までです。少し時間をおいてください`);
}

async function notifyAdmin(kind: '新しい申請' | '公開中の求人の変更', company: string, email: string, c: JobContent) {
  await sendMail({
    to: adminEmails(),
    subject: `【求人の審査】${company}「${c.title}」（${kind}）`,
    text: [
      `スポンサーから求人の${kind === '新しい申請' ? '掲載申請' : '変更申請'}がありました。`,
      '',
      `会社：${company}`,
      `申請者：${email}`,
      `職種：${c.title}（${c.employment_type}）`,
      '',
      '管理画面で内容を確認して、公開または却下してください：',
      ADMIN_JOBS_URL,
    ].join('\n'),
  });
}

const sameContent = (a: JobContent, b: JobContent) =>
  JSON.stringify(contentOf(a as unknown as Record<string, unknown>)) === JSON.stringify(contentOf(b as unknown as Record<string, unknown>));

// 求人の編集
// ・下書き／審査中／差し戻し：そのまま書き換える
// ・公開中：新しい内容は再審査に回し、承認されるまでは今の内容を載せ続ける（掲載終了日だけはすぐ変わる）
// ・掲載終了：書き換えて下書きに戻す（もう一度申請できる）
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const email = await requireUserEmail(req);
    const body = await readBody(req);
    const sponsor = await ownCorporateSponsor(email, body.sponsorId);
    const followEnd = await requireFollow(sponsor.id);
    const posting = await ownPosting(sponsor.id, params.id);
    const content = await parseJobContent(body);
    // 画像は /image でだけ変える。公開中で変更の申請（差し戻し含む）があれば、申請に入っている画像を引き継ぐ
    const pending = posting.pending_changes as { image_path?: string | null } | null;
    content.image_path =
      posting.status === 'published' && pending
        ? pending.image_path ?? null
        : ((posting.image_path as string | null) ?? null);
    const expiresAt = endOfDayJst(resolveExpiry(body.expiresDate, followEnd));
    const now = new Date().toISOString();

    if (posting.status === 'published') {
      const changed = !sameContent(content, contentOf(posting));
      if (changed) {
        const miss = missingFields(content);
        if (miss.length > 0) throw new HttpError(400, `公開中の求人の変更は、全部の項目がそろっている必要があります（足りない項目：${miss.join('・')}）`);
        await assertSubmitRate(sponsor.id);
      }
      const { error } = await supabaseAdmin
        .from('job_postings')
        .update(
          changed
            ? { pending_changes: content, revision_status: 'pending', revision_reject_reason: null, revision_submitted_at: now, expires_at: expiresAt, updated_at: now }
            : // 中身が公開中と同じに戻ったら、出していた変更の申請（や差し戻し）も片づける
              { expires_at: expiresAt, pending_changes: null, revision_status: null, revision_reject_reason: null, revision_submitted_at: null, updated_at: now }
        )
        .eq('id', posting.id);
      if (error) throw new HttpError(500, '保存できませんでした');
      if (changed) {
        await notifyAdmin('公開中の求人の変更', sponsor.display_name, email, content);
        await reviewOnSubmit(content, posting.id);
      }
      return NextResponse.json({
        ok: true,
        message: changed
          ? '変更を審査に回しました。承認されるまでは、今の内容のまま求人ページに載っています。'
          : '掲載終了日を変えました。',
      });
    }

    const reviewAgain = posting.status === 'pending' && !sameContent(content, contentOf(posting));
    if (reviewAgain) await assertSubmitRate(sponsor.id);
    const update: Record<string, unknown> = { ...content, expires_at: expiresAt, updated_at: now };
    if (posting.status === 'closed') {
      Object.assign(update, { status: 'draft', closed_at: null, closed_reason: null, reject_reason: null, published_at: null, content_updated_at: null });
    }
    const { error } = await supabaseAdmin.from('job_postings').update(update).eq('id', posting.id);
    if (error) throw new HttpError(500, '保存できませんでした');
    // 審査中の内容を書き換えたら、AIの判定も新しい内容で作り直す
    if (reviewAgain) await reviewOnSubmit(content, posting.id);
    return NextResponse.json({
      ok: true,
      message:
        posting.status === 'pending'
          ? '審査中の内容を書き換えました。'
          : posting.status === 'closed'
            ? '下書きに戻して保存しました。「運営に申請」すると、もう一度審査されます。'
            : '保存しました。',
    });
  } catch (err) {
    return handleError(err);
  }
}

// 操作：submit 運営に申請／close 掲載終了／cancel_revision 変更の申請を取り消す
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const email = await requireUserEmail(req);
    const body = await readBody(req);
    const sponsor = await ownCorporateSponsor(email, body.sponsorId);
    const posting = await ownPosting(sponsor.id, params.id);
    const now = new Date().toISOString();
    const action = body.action;

    if (action === 'submit') {
      await requireFollow(sponsor.id);
      if (posting.status !== 'draft' && posting.status !== 'rejected') throw new HttpError(409, 'この求人は申請できる状態ではありません');
      const content = contentOf(posting);
      const miss = missingFields(content);
      if (miss.length > 0) throw new HttpError(400, `申請する前に、次の項目を入力してください：${miss.join('・')}`);
      await assertSubmitRate(sponsor.id);
      const { error } = await supabaseAdmin
        .from('job_postings')
        .update({ status: 'pending', submitted_at: now, reject_reason: null, updated_at: now })
        .eq('id', posting.id)
        .in('status', ['draft', 'rejected']);
      if (error) throw new HttpError(500, '申請できませんでした');
      await notifyAdmin('新しい申請', sponsor.display_name, email, content);
      await reviewOnSubmit(content, posting.id);
      return NextResponse.json({ ok: true, message: '運営に申請しました。審査が終わると求人ページに載ります（結果はこの画面で確かめられます）。' });
    }

    if (action === 'close') {
      if (posting.status === 'closed') throw new HttpError(409, 'この求人はすでに掲載終了しています');
      await discardPendingImage(posting);
      const { error } = await supabaseAdmin
        .from('job_postings')
        .update({
          status: 'closed',
          closed_at: now,
          closed_reason: 'manual',
          pending_changes: null,
          revision_status: null,
          revision_reject_reason: null,
          updated_at: now,
        })
        .eq('id', posting.id);
      if (error) throw new HttpError(500, '掲載を終了できませんでした');
      return NextResponse.json({ ok: true, message: '掲載を終了しました。求人ページから外れます（1〜2分で反映）。' });
    }

    if (action === 'cancel_revision') {
      if (posting.status !== 'published' || !posting.revision_status) throw new HttpError(409, '取り消す変更がありません');
      await discardPendingImage(posting);
      const { error } = await supabaseAdmin
        .from('job_postings')
        .update({ pending_changes: null, revision_status: null, revision_reject_reason: null, revision_submitted_at: null, updated_at: now })
        .eq('id', posting.id);
      if (error) throw new HttpError(500, '取り消せませんでした');
      return NextResponse.json({ ok: true, message: '変更の申請を取り消しました。今の内容のまま載り続けます。' });
    }

    throw new HttpError(400, '操作が正しくありません');
  } catch (err) {
    return handleError(err);
  }
}
