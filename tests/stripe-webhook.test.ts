// Stripe からの通知（購入の確定・返金・異議申し立て・協賛の支払い）
import { NextRequest } from 'next/server';
import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { POST } from '@/app/api/stripe/webhook/route';
import { addEvent, addOrder, addSponsor, addSponsorship, outside, rowOf } from './support/helpers';

function notify(type: string, object: Record<string, unknown>, secret = 'whsec_dummy') {
  const payload = JSON.stringify({ id: 'evt_test', object: 'event', type, data: { object } });
  const signature = new Stripe('sk_test_dummy').webhooks.generateTestHeaderString({ payload, secret });
  return POST(new NextRequest('http://localhost/api/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': signature } }));
}

const paidSession = (order: Record<string, any>) => ({
  id: order.stripe_session_id,
  object: 'checkout.session',
  payment_status: 'paid',
  payment_intent: 'pi_test',
  metadata: { order_id: order.id },
});

const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
const refunds = () => outside.calls.filter((c) => c.method === 'POST' && c.url.endsWith('/v1/refunds'));

// 支払いから注文を引く問い合わせに答える
function stripeKnows(order: Record<string, any>) {
  outside.reply = (c) => {
    if (c.url.includes('/v1/checkout/sessions?')) return json({ object: 'list', data: [paidSession(order)], has_more: false });
    if (c.url.endsWith('/v1/refunds')) return json({ id: 're_test', object: 'refund' });
    return null;
  };
}

describe('チケットの購入の確定', () => {
  it('支払いの通知で「購入済み」になり、同じ通知が2回届いても変わらない', async () => {
    const order = await addOrder((await addEvent()).id);
    expect((await notify('checkout.session.completed', paidSession(order))).status).toBe(200);
    const first = await rowOf('ticket_orders', order.id);
    expect(first.status).toBe('paid');
    expect((await notify('checkout.session.completed', paidSession(order))).status).toBe(200);
    expect(await rowOf('ticket_orders', order.id)).toEqual(first);
    expect(refunds()).toHaveLength(0);
  });

  it('署名が違う通知は受け付けない', async () => {
    const order = await addOrder((await addEvent()).id);
    expect((await notify('checkout.session.completed', paidSession(order), 'whsec_wrong')).status).toBe(400);
    expect((await rowOf('ticket_orders', order.id)).status).toBe('pending');
  });

  it('支払いの間に満席になったら、チケットを渡さずに返金する', async () => {
    const event = await addEvent({ capacity: 1 });
    const order = await addOrder(event.id);
    await addOrder(event.id, { status: 'paid' });
    stripeKnows(order);
    expect((await notify('checkout.session.completed', paidSession(order))).status).toBe(200);
    expect((await rowOf('ticket_orders', order.id)).status).toBe('canceled');
    expect(refunds()).toHaveLength(1);
    expect(refunds()[0].body).toContain('payment_intent=pi_test');
    expect(refunds()[0].headers.get('idempotency-key')).toBe(`ticket-refund-${order.id}`);
  });

  it('決済画面の期限が切れたら、押さえた席を戻す', async () => {
    const order = await addOrder((await addEvent()).id);
    await notify('checkout.session.expired', { ...paidSession(order), payment_status: 'unpaid' });
    expect((await rowOf('ticket_orders', order.id)).status).toBe('canceled');
  });
});

describe('返金と異議申し立て', () => {
  it('全額返金でチケットが使えなくなり、一部だけの返金では変わらない', async () => {
    const order = await addOrder((await addEvent()).id, { status: 'paid' });
    stripeKnows(order);
    await notify('charge.refunded', { object: 'charge', payment_intent: 'pi_test', refunded: false });
    expect((await rowOf('ticket_orders', order.id)).status).toBe('paid');
    await notify('charge.refunded', { object: 'charge', payment_intent: 'pi_test', refunded: true });
    expect((await rowOf('ticket_orders', order.id)).status).toBe('refunded');
  });

  it('異議申し立ての間だけ止まり、こちらが勝てば元に戻る', async () => {
    const order = await addOrder((await addEvent()).id, { status: 'paid' });
    stripeKnows(order);
    await notify('charge.dispute.created', { object: 'dispute', payment_intent: 'pi_test' });
    expect((await rowOf('ticket_orders', order.id)).disputed_at).not.toBeNull();
    await notify('charge.dispute.closed', { object: 'dispute', payment_intent: 'pi_test', status: 'won' });
    expect((await rowOf('ticket_orders', order.id)).disputed_at).toBeNull();
  });
});

describe('協賛の支払い', () => {
  it('支払いで協賛中になり、フォロー終了日はライブの3か月後の同じ日になる', async () => {
    const event = await addEvent({ starts_at: '2027-11-30T18:00:00+09:00' });
    const sponsor = await addSponsor({ status: 'pending' });
    const sponsorship = await addSponsorship(sponsor.id, event.id, { status: 'pending', stripe_session_id: 'cs_sponsor' });
    const res = await notify('checkout.session.completed', {
      id: 'cs_sponsor', object: 'checkout.session', payment_status: 'paid', payment_intent: 'pi_s',
      metadata: { kind: 'event_sponsorship', sponsorId: sponsor.id },
    });
    expect(res.status).toBe(200);
    expect(await rowOf('event_sponsorships', sponsorship.id)).toMatchObject({ status: 'paid', follow_end_date: '2028-02-29', stripe_payment_intent_id: 'pi_s' });
    expect((await rowOf('sponsors', sponsor.id)).status).toBe('active');
  });
});
