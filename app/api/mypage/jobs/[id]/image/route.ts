import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError, requireUserEmail } from '@/lib/sponsorCoupons';
import { readLogoFile } from '@/lib/logoImage';
import {
  contentOf,
  corporateFollowEnd,
  isUuid,
  JOB_IMAGE_BUCKET,
  jobImageUrl,
  JobContent,
  ownCorporateSponsor,
  removeJobImages,
} from '@/lib/jobPostings';
import { sendMail, adminEmails } from '@/lib/mailer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// 求人の画像（1枚）。画面側で横長（16:9）に切り抜いて縮めてから送る。ここでは種類・大きさ・縦横を確かめる
// ・下書き／審査中／差し戻し：そのまま差し替える（前の画像は消す）
// ・公開中：差し替えは再審査（承認までは前の画像のまま）。外すだけならすぐ反映
// ・掲載終了：編集して下書きに戻してから

const ADMIN_JOBS_URL = `${process.env.NEXT_PUBLIC_SITE_URL || 'https://toyama-sponsor-hub.vercel.app'}/admin/jobs`;

function handleError(err: unknown) {
  if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error('/api/mypage/jobs/[id]/image error:', err);
  return NextResponse.json({ error: 'サーバーエラーが発生しました' }, { status: 500 });
}

async function load(req: NextRequest, id: string, sponsorId: string | null) {
  const email = await requireUserEmail(req);
  const sponsor = await ownCorporateSponsor(email, sponsorId);
  if (!(await corporateFollowEnd(sponsor.id))) throw new HttpError(403, '求人の編集は、企業協賛の契約中（フォロー期間中）だけできます');
  if (!isUuid(id)) throw new HttpError(404, '求人が見つかりません');
  const { data, error } = await supabaseAdmin.from('job_postings').select('*').eq('id', id).eq('sponsor_id', sponsor.id).maybeSingle();
  if (error) throw new HttpError(500, '求人を読み込めませんでした');
  if (!data) throw new HttpError(404, '求人が見つかりません');
  if (data.status === 'closed') throw new HttpError(409, '掲載終了した求人は、編集して下書きに戻してから画像を付けてください');
  return { email, sponsor, posting: data as Record<string, unknown> & { id: string; status: string; title: string; image_path: string | null } };
}

// 画像を付ける・差し替える（multipart の file）。?sponsorId=...
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const { email, sponsor, posting } = await load(req, params.id, req.nextUrl.searchParams.get('sponsorId'));
    const file = await readLogoFile(req);
    const path = `jobs/${posting.id}/${randomBytes(8).toString('hex')}.${file.ext}`;
    const { error: upError } = await supabaseAdmin.storage
      .from(JOB_IMAGE_BUCKET)
      .upload(path, file.buf, { contentType: file.mime, cacheControl: '31536000', upsert: false });
    if (upError) throw new HttpError(500, '画像を保存できませんでした');

    const now = new Date().toISOString();
    try {
      if (posting.status === 'published') {
        // 再審査：申請中の内容（なければ今の内容）に新しい画像を入れて、運営に回す
        const prev = (posting.pending_changes as JobContent | null) ?? null;
        const base = prev ? contentOf(prev as unknown as Record<string, unknown>) : contentOf(posting);
        const { error } = await supabaseAdmin
          .from('job_postings')
          .update({
            pending_changes: { ...base, image_path: path },
            revision_status: 'pending',
            revision_reject_reason: null,
            revision_submitted_at: now,
            updated_at: now,
          })
          .eq('id', posting.id);
        if (error) throw error;
        // 前に申請していた画像（今の画像とは別のもの）は使わなくなるので消す
        if (prev?.image_path && prev.image_path !== posting.image_path) await removeJobImages([prev.image_path]);
        await sendMail({
          to: adminEmails(),
          subject: `【求人の審査】${sponsor.display_name}「${posting.title}」（画像の差し替え）`,
          text: [`スポンサーが公開中の求人の画像を差し替えました（再審査）。`, '', `会社：${sponsor.display_name}`, `申請者：${email}`, '', ADMIN_JOBS_URL].join('\n'),
        });
        return NextResponse.json({
          pendingImageUrl: jobImageUrl(path),
          message: '画像の差し替えを審査に回しました。承認されるまでは、前の画像（または画像なし）のまま載っています。',
        });
      }
      const { error } = await supabaseAdmin.from('job_postings').update({ image_path: path, updated_at: now }).eq('id', posting.id);
      if (error) throw error;
      await removeJobImages([posting.image_path]);
      return NextResponse.json({ imageUrl: jobImageUrl(path), message: '画像を付けました。' });
    } catch (e) {
      await removeJobImages([path]);
      throw e instanceof HttpError ? e : new HttpError(500, '画像を保存できませんでした');
    }
  } catch (err) {
    return handleError(err);
  }
}

// 画像を外す（公開中でもすぐ反映）。?sponsorId=...
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const { posting } = await load(req, params.id, req.nextUrl.searchParams.get('sponsorId'));
    const now = new Date().toISOString();
    const prev = (posting.pending_changes as JobContent | null) ?? null;
    const update: Record<string, unknown> = { image_path: null, updated_at: now };
    const toRemove: (string | null)[] = [posting.image_path];

    if (posting.status === 'published') {
      if (posting.image_path) update.content_updated_at = now; // 載っている内容が変わる
      if (prev) {
        // 申請中の変更からも画像を外す。外した結果、今の内容と同じになれば申請ごと片づける
        if (prev.image_path && prev.image_path !== posting.image_path) toRemove.push(prev.image_path);
        const next = { ...contentOf(prev as unknown as Record<string, unknown>), image_path: null };
        const current = { ...contentOf(posting), image_path: null };
        if (JSON.stringify(next) === JSON.stringify(current)) {
          Object.assign(update, { pending_changes: null, revision_status: null, revision_reject_reason: null, revision_submitted_at: null });
        } else {
          update.pending_changes = next;
        }
      }
    } else if (!posting.image_path) {
      throw new HttpError(409, '外す画像がありません');
    }

    const { error } = await supabaseAdmin.from('job_postings').update(update).eq('id', posting.id);
    if (error) throw new HttpError(500, '画像を外せませんでした');
    await removeJobImages(toRemove);
    return NextResponse.json({ message: '画像を外しました。' });
  } catch (err) {
    return handleError(err);
  }
}
