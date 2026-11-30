// 横スクロールのロゴから開くホームページのURLを確かめて整える
// ・空なら null（リンクなし）
// ・「example.com」のように頭が無ければ https:// を付ける
// ・http / https だけ。アドレスの中のログイン情報（user:pass@）、ドメインの無いもの、localhost などは受け付けない
// ・500文字まで（データベースの制約と同じ）
export const WEBSITE_URL_MAX = 500;

export class WebsiteUrlError extends Error {}

export function normalizeWebsiteUrl(input: unknown): string | null {
  if (input === null || input === undefined) return null;
  if (typeof input !== 'string') throw new WebsiteUrlError('ホームページのURLが正しくありません');
  const raw = input.trim();
  if (!raw) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(raw)) throw new WebsiteUrlError('ホームページのURLに空白や使えない文字が入っています');

  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    throw new WebsiteUrlError('ホームページのURLが正しくありません（例：https://example.com）');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new WebsiteUrlError('ホームページのURLは https:// か http:// で始まるものにしてください');
  if (u.username || u.password) throw new WebsiteUrlError('ホームページのURLにログイン情報は入れられません');
  const host = u.hostname.toLowerCase();
  if (!host.includes('.') || host.endsWith('.') || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new WebsiteUrlError('ホームページのURLが正しくありません（例：https://example.com）');
  }
  // IPアドレス直打ちは受け付けない（社内の機器などへのリンクを防ぐ）
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')) throw new WebsiteUrlError('ホームページのURLはドメイン名で入力してください');

  const out = u.toString();
  if (out.length > WEBSITE_URL_MAX) throw new WebsiteUrlError(`ホームページのURLは${WEBSITE_URL_MAX}文字以内にしてください`);
  return out;
}
