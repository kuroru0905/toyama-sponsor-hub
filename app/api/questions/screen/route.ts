import { NextResponse } from 'next/server';
import { screenPendingQuestions } from '@/lib/jobQuestions';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

// LINEアプリから質問が届いたときに呼ばれ、まだAIが見ていない質問をふるい分ける
// 入力は受け取らない（何度呼ばれても、未判定の質問を最大3件見るだけ。質問の数はLINEアプリ側で制限している）
export async function POST() {
  try {
    await screenPendingQuestions(null, 3);
  } catch (err) {
    console.error('/api/questions/screen error:', err);
  }
  return NextResponse.json({ ok: true });
}
