# データベース

2つのアプリ（toyama-sponsor-hub と toyama-line-ticket-coupon）が、同じ Supabase を使う。
構造の正本は、このフォルダの `schema.sql`。2026-12-24 時点の本番と、列・制約・索引・関数が一致することを確かめてある。

## 構造を変えるとき

1. 変更の SQL を書き、手元か自動テストで `schema.sql` に当てて確かめる
2. 運営の承認を得てから、本番に流す（列や表を消す変更は、控えを取ってから）
3. 同じプルリクエストで `schema.sql` も直す

`schema.sql` は本番に流さない。空のデータベースに同じ構造を作るためのもの。

## このファイルに入っていないもの

**拡張機能**：`pg_cron`、`pg_net`

**画像の保存場所**：`sponsor-logos`（公開、1MBまで、PNG・JPEG・WebP）。ロゴと、`jobs/` の下に求人の画像を置く。

**定期処理**（時刻は世界標準時）

| 名前 | いつ | 内容 |
| --- | --- | --- |
| `sponsor-notices` | 5分ごと | `/api/cron/sponsor-notices` を呼ぶ（発売・出演募集・求人きっぷの送信など） |
| `stream-url-alert` | 5分ごと | `/api/cron/stream-alert` を呼ぶ（配信URLの入れ忘れの知らせ） |
| `end-finished-sponsors` | 毎日 15:05（日本 0:05） | `machikippu_end_finished_sponsors()` |
| `close-expired-job-postings` | 毎日 15:15（日本 0:15） | `machikippu_close_expired_job_postings()` |

## 今は使っていない表

`users`、`stores`、`coupons`、`coupon_redemptions`、`event_attendances` は最初の試作のもので、今のアプリからは読み書きしていない。
今のクーポンは `sponsor_coupons` と `coupon_uses`。
