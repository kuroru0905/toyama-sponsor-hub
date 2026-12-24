import { createHmac } from 'crypto';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

// 回数の上限。windowSeconds 秒の間に max 回まで true を返す（DBの中で順番に数えるので、同時に送られても超えない）
// key に個人情報は入れない（IPなどは clientHash で元に戻せない指紋にしてから渡す）
export async function hitRateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const { data, error } = await supabaseAdmin.rpc('machikippu_hit_rate_limit', { p_key: key, p_max: max, p_window_seconds: windowSeconds });
  if (error) throw error;
  return data === true;
}

// 送信元（IPアドレス）の指紋。IPそのものは保存しない
export function clientHash(req: Request): string {
  const ip = req.headers.get('x-real-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  return createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY || '').update(`client:${ip}`).digest('hex').slice(0, 32);
}
