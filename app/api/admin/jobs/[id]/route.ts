import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError } from '@/lib/sponsorCoupons';
import { requireAdminEmail } from '@/lib/adminAuth';
import { errorJson } from '@/lib/adminValidation';
import { corporateFollowEnd, discardPendingImage, endOfDayJst, isUuid, JobContent, missingFields, removeJobImages, todayJst } from '@/lib/jobPostings';
import { sendMail } from '@/lib/mailer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MYPAGE_URL = `${process.env.NEXT_PUBLIC_SITE_URL || 'https://toyama-sponsor-hub.vercel.app'}/mypage#jobs`;

function reasonOf(v: unknown): string {
  const s = typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim() : '';
  if (!s) throw new HttpError(400, '却下の理由を入力してください（企業のマイページに表示されます）');
  if (s.length > 1000) throw new HttpError(400, '却下の理由は1000文字以内で入力してください');
  return s;
}

async function mailSponsor(email: string, subject: string, lines: string[]) {
  await sendMail({ to: email, subject, text: [...lines, '', `マイページ：${MYPAGE_URL}`, '', '――', 'まちきっぷ（運営：外山企画）'].join('\n') });
}

// 運営の操作：approve 公開／reject 却下／approve_revision 変更を承認／reject_revision 変更を却下／close 掲載終了
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    await requireAdminEmail(req);
    if (!isUuid(params.id)) throw new HttpError(404, '求人が見つかりません');
    const body = (await req.json().catch(() => ({}))) as { action?: unknown; reason?: unknown; seenUpdatedAt?: unknown };
    const { data: p, error } = await supabaseAdmin
      .from('job_postings')
      .select('*, sponsors(display_name, email)')
      .eq('id', params.id)
      .maybeSingle();
    if (error) throw new HttpError(500, '求人を読み込めませんでした');
    if (!p) throw new HttpError(404, '求人が見つかりません');
    const sp = (Array.isArray(p.sponsors) ? p.sponsors[0] : p.sponsors) as { display_name: string; email: string } | null;
    const now = new Date().toISOString();

    // 審査画面を開いたあとに企業が内容を書き換えていたら、見ていない内容を公開しないよう止める
    if (body.action === 'approve' || body.action === 'approve_revision') {
      const seen = typeof body.seenUpdatedAt === 'string' ? new Date(body.seenUpdatedAt).getTime() : NaN;
      if (!Number.isFinite(seen) || seen !== new Date(p.updated_at as string).getTime()) {
        throw new HttpError(409, '審査画面を開いたあとに内容が変わりました。「最新にする」を押して、もう一度確かめてください');
      }
    }

    switch (body.action) {
      case 'approve': {
        if (p.status !== 'pending') throw new HttpError(409, '審査中の求人ではありません');
        const followEnd = await corporateFollowEnd(p.sponsor_id as string);
        if (!followEnd) throw new HttpError(409, 'この企業は企業協賛のフォロー期間外のため公開できません');
        const miss = missingFields(p as unknown as JobContent);
        if (miss.length > 0) throw new HttpError(409, `足りない項目があります：${miss.join('・')}`);
        // 掲載終了日：空・過去・フォロー終了日より後なら、フォロー終了日にそろえる
        const exp = p.expires_at ? new Date(p.expires_at as string).toISOString() : null;
        const expires =
          !exp || exp.slice(0, 10) < todayJst() || new Date(exp).getTime() > new Date(endOfDayJst(followEnd)).getTime() ? endOfDayJst(followEnd) : exp;
        const { error: e2 } = await supabaseAdmin
          .from('job_postings')
          .update({ status: 'published', published_at: now, content_updated_at: now, reject_reason: null, expires_at: expires, updated_at: now })
          .eq('id', p.id)
          .eq('status', 'pending');
        if (e2) throw new HttpError(500, '公開できませんでした');
        if (sp?.email) await mailSponsor(sp.email, `【まちきっぷ】求人「${p.title}」を公開しました`, [`${sp.display_name} 様`, '', `求人「${p.title}」の審査が終わり、求人ページに公開しました。`]);
        return NextResponse.json({ ok: true, message: '公開しました' });
      }
      case 'reject': {
        if (p.status !== 'pending') throw new HttpError(409, '審査中の求人ではありません');
        const reason = reasonOf(body.reason);
        const { error: e2 } = await supabaseAdmin
          .from('job_postings')
          .update({ status: 'rejected', reject_reason: reason, updated_at: now })
          .eq('id', p.id)
          .eq('status', 'pending');
        if (e2) throw new HttpError(500, '却下できませんでした');
        if (sp?.email)
          await mailSponsor(sp.email, `【まちきっぷ】求人「${p.title}」を差し戻しました`, [
            `${sp.display_name} 様`,
            '',
            `求人「${p.title}」を差し戻しました。理由：`,
            reason,
            '',
            'マイページで内容を直して、もう一度申請してください。',
          ]);
        return NextResponse.json({ ok: true, message: '却下しました（理由は企業のマイページに表示されます）' });
      }
      case 'approve_revision': {
        if (p.status !== 'published' || p.revision_status !== 'pending' || !p.pending_changes) throw new HttpError(409, '審査中の変更がありません');
        const c = p.pending_changes as JobContent;
        const miss = missingFields(c);
        if (miss.length > 0) throw new HttpError(409, `足りない項目があります：${miss.join('・')}`);
        const { error: e2 } = await supabaseAdmin
          .from('job_postings')
          .update({
            genre_id: c.genre_id,
            title: c.title,
            employment_type: c.employment_type,
            description: c.description,
            location: c.location,
            wage: c.wage,
            working_hours: c.working_hours,
            holidays: c.holidays,
            requirements: c.requirements,
            age_condition: c.age_condition,
            age_upper_limit: c.age_upper_limit,
            age_reason: c.age_reason,
            apply_method: c.apply_method,
            apply_target: c.apply_target,
            image_path: c.image_path ?? null,
            pending_changes: null,
            revision_status: null,
            revision_reject_reason: null,
            revision_submitted_at: null,
            content_updated_at: now,
            updated_at: now,
          })
          .eq('id', p.id);
        if (e2) throw new HttpError(500, `変更を反映できませんでした（${e2.message}）`);
        // 画像が差し替わったら、前の画像のファイルを消す
        if (p.image_path && p.image_path !== (c.image_path ?? null)) await removeJobImages([p.image_path as string]);
        if (sp?.email) await mailSponsor(sp.email, `【まちきっぷ】求人「${c.title}」の変更を反映しました`, [`${sp.display_name} 様`, '', `求人「${c.title}」の変更を承認し、求人ページに反映しました。`]);
        return NextResponse.json({ ok: true, message: '変更を承認して、求人ページに反映しました' });
      }
      case 'reject_revision': {
        if (p.status !== 'published' || p.revision_status !== 'pending') throw new HttpError(409, '審査中の変更がありません');
        const reason = reasonOf(body.reason);
        // 却下しても企業が直して出し直せるよう、申請の中身（画像を含む）は残す
        const { error: e2 } = await supabaseAdmin
          .from('job_postings')
          .update({ revision_status: 'rejected', revision_reject_reason: reason, updated_at: now })
          .eq('id', p.id);
        if (e2) throw new HttpError(500, '却下できませんでした');
        if (sp?.email)
          await mailSponsor(sp.email, `【まちきっぷ】求人「${p.title}」の変更を差し戻しました`, [
            `${sp.display_name} 様`,
            '',
            `求人「${p.title}」の変更を差し戻しました（今の内容のまま載っています）。理由：`,
            reason,
          ]);
        return NextResponse.json({ ok: true, message: '変更を却下しました（今の内容のまま載り続けます）' });
      }
      case 'close': {
        if (p.status === 'closed') throw new HttpError(409, 'すでに掲載終了しています');
        await discardPendingImage(p);
        const { error: e2 } = await supabaseAdmin
          .from('job_postings')
          .update({ status: 'closed', closed_at: now, closed_reason: 'manual', pending_changes: null, revision_status: null, updated_at: now })
          .eq('id', p.id);
        if (e2) throw new HttpError(500, '掲載を終了できませんでした');
        return NextResponse.json({ ok: true, message: '掲載を終了しました' });
      }
      default:
        throw new HttpError(400, '操作が正しくありません');
    }
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}
