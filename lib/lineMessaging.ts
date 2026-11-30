// LINE公式アカウント（Messaging API）から友だち全員に一斉配信する
// 環境変数 LINE_CHANNEL_ACCESS_TOKEN（Messaging APIチャネルの長期アクセストークン）が無ければ送らない
// ※ 無料プラン（コミュニケーションプラン）は月200通まで。友だち1人に1回送ると1通

export async function broadcastLine(text: string, retryKey: string): Promise<boolean> {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) {
    console.warn('[line] LINE_CHANNEL_ACCESS_TOKEN が未設定のため配信をスキップしました');
    return false;
  }
  try {
    const res = await fetch('https://api.line.me/v2/bot/message/broadcast', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        // 同じお知らせを二重に配信しないための再送キー（UUID形式）
        'X-Line-Retry-Key': retryKey,
      },
      body: JSON.stringify({ messages: [{ type: 'text', text: text.slice(0, 5000) }] }),
      cache: 'no-store',
    });
    if (res.ok || res.status === 409) return true; // 409 = 同じ再送キーで配信済み
    console.error('[line] 一斉配信に失敗しました', res.status, await res.text());
    return false;
  } catch (err) {
    console.error('[line] 一斉配信でエラー', err);
    return false;
  }
}

// イベントID＋種類から、決まったUUID形式の再送キーを作る
export function retryKeyFor(eventId: string, kind: 'recruit' | 'sale'): string {
  const hex = eventId.replace(/-/g, '').toLowerCase();
  const tag = kind === 'recruit' ? '1' : '2';
  const h = (tag + hex).slice(0, 32).padEnd(32, '0');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// 1人に送る（公演中止・返金のお知らせなど）。月200通の無料枠に数えられる
export async function pushLine(to: string, text: string, retryKey: string): Promise<boolean> {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) {
    console.warn('[line] LINE_CHANNEL_ACCESS_TOKEN が未設定のため送信をスキップしました');
    return false;
  }
  try {
    const res = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Line-Retry-Key': retryKey },
      body: JSON.stringify({ to, messages: [{ type: 'text', text: text.slice(0, 5000) }] }),
      cache: 'no-store',
    });
    if (res.ok || res.status === 409) return true;
    console.error('[line] 個別送信に失敗しました', res.status, await res.text());
    return false;
  } catch (err) {
    console.error('[line] 個別送信でエラー', err);
    return false;
  }
}

// 任意の文字列から、決まったUUID形式の再送キーを作る（同じ相手に同じお知らせを二重に送らない）
export function retryKeyFromSeed(seed: string): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { createHash } = require('crypto') as typeof import('crypto');
  const h = createHash('sha256').update(seed).digest('hex').slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// 複数人にまとめて送る（Flex Message などの任意のメッセージ）。1回の宛先は500人まで
// 返り値：送れたら true。409（同じ再送キーで送信済み）も true
export async function multicastLine(to: string[], messages: unknown[], retryKey: string): Promise<boolean> {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) {
    console.warn('[line] LINE_CHANNEL_ACCESS_TOKEN が未設定のため送信をスキップしました');
    return false;
  }
  if (to.length === 0) return true;
  if (to.length > 500) throw new Error('multicast は1回500人までです');
  try {
    const res = await fetch('https://api.line.me/v2/bot/message/multicast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Line-Retry-Key': retryKey },
      body: JSON.stringify({ to, messages }),
      cache: 'no-store',
    });
    if (res.ok || res.status === 409) return true;
    console.error('[line] まとめて送信に失敗しました', res.status, await res.text());
    return false;
  } catch (err) {
    console.error('[line] まとめて送信でエラー', err);
    return false;
  }
}

// 今月の送信できる通数（上限・使った数）。取れなければ null
export async function lineMessageQuota(): Promise<{ limit: number | null; used: number; remaining: number | null } | null> {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) return null;
  try {
    const headers = { Authorization: `Bearer ${token}` };
    const [q, c] = await Promise.all([
      fetch('https://api.line.me/v2/bot/message/quota', { headers, cache: 'no-store' }),
      fetch('https://api.line.me/v2/bot/message/quota/consumption', { headers, cache: 'no-store' }),
    ]);
    if (!q.ok || !c.ok) return null;
    const quota = (await q.json()) as { type?: string; value?: number };
    const used = ((await c.json()) as { totalUsage?: number }).totalUsage ?? 0;
    // type = none は上限なし（従量課金のプランなど）
    const limit = quota.type === 'limited' && typeof quota.value === 'number' ? quota.value : null;
    return { limit, used, remaining: limit === null ? null : Math.max(0, limit - used) };
  } catch {
    return null;
  }
}
