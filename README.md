# toyama-sponsor-hub

「まちきっぷ」のサイト。協賛の申込、協賛者のマイページ、運営の管理画面を受け持つ。
チケット・クーポン・求人を見る LINE アプリは、別のリポジトリ（[toyama-line-ticket-coupon](https://github.com/kuroru0905/toyama-line-ticket-coupon)）にある。

## 全体の形

| 部品 | 役目 |
| --- | --- |
| このリポジトリ（Next.js、Vercel） | 協賛の申込と支払い、マイページ、管理画面、AIの呼び出し、メール、公式LINEからの送信 |
| toyama-line-ticket-coupon（Next.js、Vercel） | LINE の中で開くアプリ。チケットの購入と入場、クーポン、求人、見学・体験 |
| Supabase | データベース（2つのアプリで共通）、ログイン、画像の保存場所、定期処理 |
| Stripe | 支払い。通知（Webhook）は**このリポジトリだけ**で受ける |

## 主な画面

| パス | 内容 |
| --- | --- |
| `/` | サイトのトップと協賛の申込 |
| `/mypage` | 協賛者のマイページ（メールのリンクでログイン） |
| `/perform` | 出演の応募 |
| `/admin/*` | 管理画面（`ADMIN_EMAILS` のメールだけ） |

管理画面は、協賛者・協賛・イベント・クーポン・求人・質問・見学きっぷ・出演の応募・ロゴの掲示に分かれている。

## 大事な決まり

- 企業とお店の協賛は、イベント1回ごとの支払い。ファンサポーターだけが月額
- 協賛のフォロー期間は、ライブの3か月後の同じ日まで（同じ日がない月は月末）。データベースが自動で決める
- 求人と見学きっぷを出せるのは、フォロー期間中の企業だけ。公開するかは必ず運営が決める
- AI（`lib/ai.ts`）は、要約・下書き・事前チェックだけに使う。AIが使えないときも、公開や申請は止まらない
- チケットの確定と返金は、Stripe の通知を受けた `app/api/stripe/webhook/route.ts` で行う。定員と二重購入の確認は、データベースの関数の中で行う

## 環境変数（Vercel）

| 変数 | 内容 |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase の URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase の公開キー（ログインに使う） |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase のサーバー用の鍵（秘密） |
| `STRIPE_SECRET_KEY` | Stripe の鍵（秘密） |
| `STRIPE_WEBHOOK_SECRET` | Stripe の通知の署名の鍵（秘密） |
| `STRIPE_PRICE_FAN` | ファンサポーター（月額）の価格ID |
| `ADMIN_EMAILS` | 管理者のメール（カンマ区切り） |
| `GMAIL_USER`、`GMAIL_APP_PASSWORD` | メールの送信（後ろは秘密）。無いときは送らずに進む |
| `LINE_CHANNEL_ACCESS_TOKEN` | 公式LINEからの送信（秘密） |
| `ANTHROPIC_API_KEY` | AI（秘密） |
| `CRON_SECRET` | 定期処理の合言葉（秘密） |
| `NEXT_PUBLIC_SITE_URL`、`LIFF_URL`、`NEXT_PUBLIC_LINE_ADD_URL`、`COUPON_ADMIN_URL` | リンク先 |

変えたあとは、Vercel でもう一度デプロイする。

## Stripe の通知

送り先は `https://<本番ドメイン>/api/stripe/webhook`。使う通知は次のとおり。

- 購入と協賛：`checkout.session.completed`、`checkout.session.expired`
- 返金と異議申し立て：`charge.refunded`、`charge.dispute.created`、`charge.dispute.closed`
- 請求書と月額：`invoice.paid`、`invoice.payment_failed`、`invoice.voided`、`invoice.marked_uncollectible`、`customer.subscription.deleted`

## 動かし方

```bash
npm ci
npm run dev        # 画面を手元で開く（環境変数が要る）
npm run typecheck  # 型の確認
npm run build      # 本番と同じビルド
```

## 自動テスト

購入の確定、返金、協賛の支払い、求人の申請から公開までを確かめる。
空のデータベースを毎回作り、`supabase/schema.sql` を流して動かす。Stripe・AI・メールは模擬で、本番にはつながらない。

GitHub では、プルリクエストのたびに自動で動く。手元で動かすときは、Linux（Windows は WSL）と Postgres、`psql` が要る。

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres npm test
```

## データベース

構造は [supabase/schema.sql](supabase/schema.sql)、変え方と定期処理は [supabase/README.md](supabase/README.md)。
