// すべてのテストの前に読む設定。外のサービスへは、模擬したもの以外つながらないようにする
import { afterEach, beforeEach, vi } from 'vitest';
import { outside, resetDb } from './helpers';

process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon';
process.env.STRIPE_SECRET_KEY = 'sk_test_dummy';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_dummy';
process.env.ADMIN_EMAILS = 'admin@example.com';
for (const k of ['ANTHROPIC_API_KEY', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'LINE_CHANNEL_ACCESS_TOKEN']) delete process.env[k];

// Stripe の部品は独自の通信を使うので、下の模擬を通る fetch に切り替える（署名の検査などは本物のまま）
vi.mock('stripe', async (original) => {
  const { default: Stripe } = await original<typeof import('stripe')>();
  class TestStripe extends Stripe {
    constructor(key: string, config?: ConstructorParameters<typeof Stripe>[1]) {
      super(key, { ...config, httpClient: Stripe.createFetchHttpClient((...a: Parameters<typeof fetch>) => globalThis.fetch(...a)), maxNetworkRetries: 0 });
    }
  }
  return { default: TestStripe };
});

const realFetch = globalThis.fetch;
beforeEach(() => {
  resetDb();
  outside.calls.length = 0;
  outside.reply = null;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith(process.env.NEXT_PUBLIC_SUPABASE_URL!)) return realFetch(input, init);
    const call = { url, method: init?.method ?? 'GET', body: String(init?.body ?? ''), headers: new Headers(init?.headers) };
    outside.calls.push(call);
    const res = outside.reply?.(call);
    if (!res) throw new Error(`テストで用意していない通信です：${call.method} ${url}`);
    return res;
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});
