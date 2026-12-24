import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError } from '@/lib/sponsorCoupons';
import { requireAdminEmail } from '@/lib/adminAuth';
import { errorJson } from '@/lib/adminValidation';
import { isUuid } from '@/lib/jobPostings';
import { notifyCompanyNewQuestion, notifyCompanySentBack, recordQaDecision } from '@/lib/jobQuestions';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// 運営：質問と回答の確認
//   approve_question：質問を企業に渡す（question_review → awaiting_answer）
//   reject_question ：質問を載せない（question_review → rejected）
//   publish         ：回答を確かめて公開（answer_review → published）
//   send_back       ：回答を企業に差し戻す（answer_review → awaiting_answer、理由は企業に出る）
//   hide            ：公開をやめる（published → hidden）
const FROM: Record<string, string> = {
  approve_question: 'question_review',
  reject_question: 'question_review',
  publish: 'answer_review',
  send_back: 'answer_review',
  hide: 'published',
};

function noteOf(v: unknown): string {
  const s = typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim() : '';
  if (!s) throw new HttpError(400, '差し戻す理由を入力してください（企業のマイページとメールに出ます）');
  if (s.length > 1000) throw new HttpError(400, '差し戻す理由は1000文字以内で入力してください');
  return s;
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    await requireAdminEmail(req);
    if (!isUuid(params.id)) throw new HttpError(404, '質問が見つかりません');
    const body = (await req.json().catch(() => ({}))) as { action?: unknown; note?: unknown };
    const action = typeof body.action === 'string' ? body.action : '';
    const from = FROM[action];
    if (!from) throw new HttpError(400, '操作が正しくありません');

    const { data: q } = await supabaseAdmin.from('job_questions').select('id, posting_id, status, answer').eq('id', params.id).maybeSingle();
    if (!q) throw new HttpError(404, '質問が見つかりません');
    if (q.status !== from) throw new HttpError(409, '状態が変わっています。画面を最新にしてください');

    const now = new Date().toISOString();
    let patch: Record<string, unknown>;
    let message: string;
    let note = '';
    switch (action) {
      case 'approve_question':
        patch = { status: 'awaiting_answer' };
        message = '質問を企業に渡しました（企業にメールで知らせました）';
        break;
      case 'reject_question':
        patch = { status: 'rejected' };
        message = 'この質問は載せないことにしました';
        break;
      case 'publish':
        if (!q.answer) throw new HttpError(409, '回答がありません');
        patch = { status: 'published', published_at: now, admin_note: null };
        message = '回答を公開しました（LINEアプリの求人ページに載ります）';
        break;
      case 'send_back':
        note = noteOf(body.note);
        patch = { status: 'awaiting_answer', admin_note: note };
        message = '回答を企業に差し戻しました（企業にメールで知らせました）';
        break;
      default:
        patch = { status: 'hidden' };
        message = '公開をやめました';
    }
    const { data: updated, error } = await supabaseAdmin
      .from('job_questions')
      .update({ ...patch, updated_at: now })
      .eq('id', q.id)
      .eq('status', from)
      .select('id');
    if (error) throw new HttpError(500, '保存できませんでした');
    if (!updated || updated.length === 0) throw new HttpError(409, '状態が変わっています。画面を最新にしてください');

    if (action === 'approve_question') {
      await recordQaDecision('job_question', q.id as string, 'approved');
      await notifyCompanyNewQuestion(q.posting_id as string);
    } else if (action === 'reject_question') {
      await recordQaDecision('job_question', q.id as string, 'rejected');
    } else if (action === 'publish') {
      await recordQaDecision('job_answer', q.id as string, 'approved');
    } else if (action === 'send_back') {
      await recordQaDecision('job_answer', q.id as string, 'rejected');
      await notifyCompanySentBack(q.posting_id as string, note);
    }
    return NextResponse.json({ ok: true, message });
  } catch (err) {
    const { status, body } = errorJson(err);
    return NextResponse.json(body, { status });
  }
}
