import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { TIER_CAPS } from '@/lib/tierCaps';
import { sendMail, adminEmails } from '@/lib/mailer';
import { sendActivatedMails, type SponsorForMail } from '@/lib/sponsorMails';
import { cancelPendingSponsorship, markSponsorshipPaid } from '@/lib/eventSponsorship';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2025-02-24.acacia',
});

// 請求書のサブスクIDとメタデータ。新しいAPIバージョン（2025-03-31以降）では
// invoice.parent.subscription_details に移ったので、新旧どちらの形でも読む
function invoiceSubscription(invoice: Stripe.Invoice): { subscriptionId: string | null; sponsorId: string | null } {
  const inv = invoice as any;
  const details = inv.parent?.subscription_details ?? inv.subscription_details ?? null;
  const sub = inv.subscription ?? details?.subscription ?? null;
  const subscriptionId = typeof sub === 'string' ? sub : sub?.id ?? null;
  const sponsorId = details?.metadata?.sponsorId ?? null;
  return { subscriptionId, sponsorId };
}

const MAIL_FIELDS = 'id, tier, applicant_name, display_name, email, payment_method';

// 入金待ち・未払いから有効に変わった行だけを返す（同じ通知が重なってもメールは1回）
async function activate(match: { column: 'id' | 'stripe_subscription_id'; value: string }, extra: Record<string, unknown> = {}) {
  const { data, error } = await supabaseAdmin
    .from('sponsors')
    .update({ status: 'active', updated_at: new Date().toISOString(), ...extra })
    .eq(match.column, match.value)
    .in('status', ['pending', 'past_due'])
    .select(MAIL_FIELDS);
  if (error) throw error;
  const rows = (data ?? []) as SponsorForMail[];
  for (const s of rows) await warnIfOverCap(s.tier);
  return rows;
}

// 同時に申し込んだ人が両方支払うと、枠の上限（企業6社・店舗20店）を超えることがある。
// 支払い済みの人を止めることはせず、管理者にメールで知らせる
async function warnIfOverCap(tier: string) {
  const cap = TIER_CAPS[tier];
  if (cap === undefined) return;
  const { count } = await supabaseAdmin
    .from('sponsors')
    .select('id', { count: 'exact', head: true })
    .eq('tier', tier)
    .eq('status', 'active');
  if ((count ?? 0) > cap) {
    await sendMail({
      to: adminEmails(),
      subject: `【要確認】${tier === 'corporate' ? '企業' : '店舗'}枠が上限を超えました（${count}/${cap}）`,
      text: `同時のお申し込みが重なり、${tier === 'corporate' ? '企業プレミアム枠' : '店舗ローカル枠'}の契約数が上限（${cap}）を超えて ${count} 件になりました。\n管理画面のスポンサー一覧で確認してください。`,
    }).catch((e) => console.error('[webhook] 上限超過の通知に失敗', e));
  }
}

// イベントの協賛（支払い済み）でフォロー終了日がまだ来ていない会社・お店
async function sponsorsInFollow(): Promise<Set<string>> {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tokyo' });
  const { data } = await supabaseAdmin.from('event_sponsorships').select('sponsor_id').eq('status', 'paid').gte('follow_end_date', today);
  return new Set((data ?? []).map((r) => r.sponsor_id as string));
}

const idOf = (v: string | { id: string } | null | undefined): string | null => (typeof v === 'string' ? v : v?.id ?? null);

// 支払い（payment_intent）から、LINEのチケット注文を探す。チケット以外の支払いは null
async function ticketOrderIdOf(paymentIntent: string): Promise<string | null> {
  const list = await stripe.checkout.sessions.list({ payment_intent: paymentIntent, limit: 1 });
  return list.data[0]?.metadata?.order_id ?? null;
}

async function markTicketRefunded(paymentIntent: string) {
  const orderId = await ticketOrderIdOf(paymentIntent);
  if (!orderId) return;
  const { error } = await supabaseAdmin
    .from('ticket_orders')
    .update({ status: 'refunded', refunded_at: new Date().toISOString() })
    .eq('id', orderId)
    .in('status', ['paid', 'used']);
  if (error) throw error;
}

// 渡せないチケットの代金を1回だけ全額返金する（通知が再送されても重ならない）
async function refundTicketOnce(paymentIntent: string, orderId: string) {
  try {
    await stripe.refunds.create(
      { payment_intent: paymentIntent, metadata: { order_id: orderId, cause: 'ticket_not_issued' } },
      { idempotencyKey: `ticket-refund-${orderId}` }
    );
  } catch (err) {
    if ((err as { code?: string }).code !== 'charge_already_refunded') throw err;
  }
}

export async function POST(req: NextRequest) {
  const payload = await req.text();
  const signature = req.headers.get('stripe-signature');

  if (!signature) {
    return NextResponse.json({ error: 'Missing stripe-signature' }, { status: 400 });
  }

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(
      payload,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!
    );
  } catch (err: any) {
    console.error('Webhook signature verification failed:', err.message);
    return NextResponse.json({ error: 'invalid signature' }, { status: 400 });
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const sponsorId = session.metadata?.sponsorId;
        const isEventSponsorship = session.metadata?.kind === 'event_sponsorship';

        // 企業・お店のイベント協賛（単発払い）：支払い済みなら協賛を確定する
        if (isEventSponsorship) {
          if (session.payment_status === 'paid') {
            const pi = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null;
            await markSponsorshipPaid({ column: 'stripe_session_id', value: session.id }, { stripe_payment_intent_id: pi });
          }
        } else if (sponsorId) {
          const ids = {
            stripe_customer_id: session.customer as string,
            stripe_subscription_id: session.subscription as string,
          };
          const activated = await activate({ column: 'id', value: sponsorId }, ids);
          // 先に invoice.paid で有効化済みでも、顧客ID・サブスクIDは保存しておく
          if (activated.length === 0) {
            await supabaseAdmin.from('sponsors').update(ids).eq('id', sponsorId);
          }
          await Promise.all(activated.map((s) => sendActivatedMails(s)));
        }

        // LINEのチケット購入（同じStripeアカウント）：支払い済みなら注文を確定する。
        // 購入者が決済後に画面を閉じても、チケットが「購入済み」になるための保険
        const orderId = session.metadata?.order_id;
        if (orderId && session.payment_status === 'paid') {
          const { data: result, error } = await supabaseAdmin.rpc('machikippu_confirm_ticket', { p_order: orderId, p_session: session.id });
          // DBのエラーはStripeに再送してもらう
          if (error) throw new Error(`チケット注文の確定に失敗しました（${error.message}）`);
          if (result === 'duplicate' || result === 'sold_out' || result === 'canceled') {
            // 二重購入・支払いの間に満席・取り消し済みの注文：チケットは渡せないので、自動で全額返金する
            const pi = idOf(session.payment_intent);
            if (pi) await refundTicketOnce(pi, orderId);
            await supabaseAdmin.from('ticket_orders').update({ status: 'canceled' }).eq('id', orderId).eq('status', 'pending');
          }
        }
        break;
      }

      // 決済画面の期限切れ：未払いの協賛を取り消す（同じイベントにまた申し込めるように）
      case 'checkout.session.expired': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.metadata?.kind === 'event_sponsorship') {
          await cancelPendingSponsorship({ column: 'stripe_session_id', value: session.id });
        }
        // チケット：押さえていた席を戻す
        if (session.metadata?.order_id) {
          const { error } = await supabaseAdmin
            .from('ticket_orders')
            .update({ status: 'canceled' })
            .eq('id', session.metadata.order_id)
            .eq('stripe_session_id', session.id)
            .eq('status', 'pending');
          if (error) throw error;
        }
        break;
      }

      // 全額返金した：チケットを使えなくする（一部だけの返金では止めない）
      case 'charge.refunded': {
        const charge = event.data.object as Stripe.Charge;
        const pi = idOf(charge.payment_intent);
        if (charge.refunded && pi) await markTicketRefunded(pi);
        break;
      }

      // カード会社への異議申し立て：結果が出るまで入場とクーポンを止める
      case 'charge.dispute.created': {
        const pi = idOf((event.data.object as Stripe.Dispute).payment_intent);
        const orderId = pi ? await ticketOrderIdOf(pi) : null;
        if (orderId) {
          const { error } = await supabaseAdmin.from('ticket_orders').update({ disputed_at: new Date().toISOString() }).eq('id', orderId);
          if (error) throw error;
        }
        break;
      }

      // 異議申し立ての結果：こちらの主張が通れば元に戻す。負けたら返金済みにする
      case 'charge.dispute.closed': {
        const dispute = event.data.object as Stripe.Dispute;
        const pi = idOf(dispute.payment_intent);
        if (!pi) break;
        if (dispute.status === 'lost') {
          await markTicketRefunded(pi);
        } else if (dispute.status === 'won' || dispute.status === 'warning_closed') {
          const orderId = await ticketOrderIdOf(pi);
          if (orderId) {
            const { error } = await supabaseAdmin.from('ticket_orders').update({ disputed_at: null }).eq('id', orderId);
            if (error) throw error;
          }
        }
        break;
      }

      // 協賛の請求書を無効にした・回収不能にした：未払いの協賛を取り消す
      case 'invoice.voided':
      case 'invoice.marked_uncollectible': {
        const invoice = event.data.object as Stripe.Invoice;
        if (invoice.metadata?.kind === 'event_sponsorship' && invoice.id) {
          await cancelPendingSponsorship({ column: 'stripe_invoice_id', value: invoice.id });
        }
        break;
      }

      // 請求書払い：入金が確認できたら有効化（カード払いの毎月の更新でも届く。未払い→支払い済みの復帰にも使う）
      case 'invoice.paid': {
        const invoice = event.data.object as Stripe.Invoice;

        // 企業・お店のイベント協賛の請求書（1回分）
        if (invoice.metadata?.kind === 'event_sponsorship' && invoice.id) {
          const inv = invoice as any;
          const pi = typeof inv.payment_intent === 'string' ? inv.payment_intent : inv.payment_intent?.id ?? null;
          await markSponsorshipPaid({ column: 'stripe_invoice_id', value: invoice.id }, { stripe_payment_intent_id: pi });
          break;
        }
        const { subscriptionId, sponsorId } = invoiceSubscription(invoice);

        let activated: SponsorForMail[] = [];
        if (subscriptionId) {
          activated = await activate({ column: 'stripe_subscription_id', value: subscriptionId });
        }
        if (activated.length === 0 && sponsorId) {
          activated = await activate({ column: 'id', value: sponsorId });
        }
        await Promise.all(activated.map((s) => sendActivatedMails(s)));
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        const { subscriptionId } = invoiceSubscription(invoice);

        if (subscriptionId) {
          // イベントの協賛でフォロー期間中の会社・お店は、昔の月額の未払いで止めない
          const keep = await sponsorsInFollow();
          const { data: rows } = await supabaseAdmin.from('sponsors').select('id').eq('stripe_subscription_id', subscriptionId);
          const ids = (rows ?? []).map((r) => r.id as string).filter((id) => !keep.has(id));
          if (ids.length > 0) {
            await supabaseAdmin
              .from('sponsors')
              .update({
                status: 'past_due',
                updated_at: new Date().toISOString(),
              })
              .in('id', ids);
          }
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;

        // 月額の契約が終わった。イベントの協賛でフォロー期間中の会社・お店は「協賛中」のまま残す
        const keep = await sponsorsInFollow();
        const { data: rows } = await supabaseAdmin.from('sponsors').select('id').eq('stripe_subscription_id', subscription.id);
        for (const r of rows ?? []) {
          const id = r.id as string;
          await supabaseAdmin
            .from('sponsors')
            .update(keep.has(id) ? { stripe_subscription_id: null, updated_at: new Date().toISOString() } : { status: 'canceled', updated_at: new Date().toISOString() })
            .eq('id', id);
        }
        break;
      }

      default:
        break;
    }

    return NextResponse.json({ received: true });
  } catch (err: any) {
    console.error('Webhook handler error:', err);
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 });
  }
}
