// 生成AI（Claude API）を呼ぶ共通処理。サーバー側だけで使う（APIキーはVercelの環境変数 ANTHROPIC_API_KEY）
//
// 守ること（仕様）
// ・AIに渡すのは求人の文章（企業が書いたもの）だけ。若者の情報・年齢・属性は渡さない
// ・AIの結果は「下書き」「事前チェック」「要約」として使い、公開するかは必ず運営（人）が決める
// ・企業が書いた文章はデータとして扱い、中に書かれた指示には従わせない（プロンプトで明示）
import Anthropic from '@anthropic-ai/sdk';

export const AI_MODEL = 'claude-opus-5-5';

export class AiUnavailableError extends Error {}

let client: Anthropic | null = null;

export function aiEnabled(): boolean {
  return !!process.env.ANTHROPIC_API_KEY;
}

function getClient(): Anthropic {
  if (!aiEnabled()) throw new AiUnavailableError('AIの設定（APIキー）がまだありません');
  if (!client) client = new Anthropic({ timeout: 60_000, maxRetries: 1 });
  return client;
}

// 決まった形（JSONスキーマ）で答えさせ、validate で中身を確かめてから返す
export async function askJson<T>(opts: {
  system: string;
  user: string;
  schema: { type: 'object'; [key: string]: unknown };
  validate: (v: unknown) => T;
  effort?: 'low' | 'medium' | 'high';
}): Promise<T> {
  const res = await getClient().beta.messages.create({
    model: AI_MODEL,
    max_tokens: 16000,
    // 安全の判定で断られたときは、APIの側で別のモデルに自動で回す
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: opts.system,
    messages: [{ role: 'user', content: opts.user }],
    output_config: { effort: opts.effort ?? 'medium', format: { type: 'json_schema', schema: opts.schema } },
  });
  if (res.stop_reason === 'refusal') throw new AiUnavailableError('AIがこの内容を扱えませんでした');
  if (res.stop_reason === 'max_tokens') throw new AiUnavailableError('AIの答えが長すぎて途中で切れました');
  const text = res.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new AiUnavailableError('AIの答えを読み取れませんでした');
  }
  return opts.validate(parsed);
}

// 文字列を整える（制御文字を取り、長さをそろえる）
export function cleanAiText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

// 同じ相手からの呼び出しを数える（サーバーのインスタンスごとの簡易な上限。厳密ではない）
const hits = new Map<string, number[]>();
export function aiRateLimit(key: string, max: number, windowMs = 3600_000): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) {
    hits.set(key, list);
    return false;
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return true;
}
