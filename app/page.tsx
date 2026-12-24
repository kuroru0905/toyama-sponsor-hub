'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import Link from 'next/link';
import { Check, X } from 'lucide-react';
import { Badge, Button, Em, Field, Headline, Notice, TIER_METAL, Wordmark, buttonClass, rich } from '@/components/ui';
import { Tilt } from '@/components/motion';

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

type TierType = 'corporate' | 'store' | 'fan';

interface Sponsor {
  id: string;
  tier: TierType;
  display_name: string;
  created_at: string;
}

type Plan = {
  id: TierType;
  name: string;
  short: string;
  who: string; // だれ向けか
  give: string; // 何を出すか（カードの見出し）
  price: string;
  per: 'event' | 'month'; // 企業・お店はイベント1回ごと、ファンは月額
  target: string;
  unit: string;
  lead: string;
  includes: string;
  features: string[];
};

type SponsorEvent = {
  id: string;
  title: string;
  venue: string;
  starts_at: string;
  deadline: string;
  caps: { corporate: number; store: number }; // イベントごとの上限（0＝その枠は募集しない）
  remaining: { corporate: number; store: number };
};

// 協賛の受付は開催の何日前まで（サーバーの lib/eventSponsorship.ts と同じ）
const SPONSOR_DEADLINE_DAYS = 7;

const fmtEventDate = (iso: string) =>
  new Date(iso).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', weekday: 'short' });

// フォロー終了日＝開催日（日本時間）の3か月後の同じ日。その日がない月は月末（DBの計算と同じ）
function fmtFollowEnd(iso: string): string {
  const [y, m, d] = new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Tokyo' }).split('-').map(Number);
  const ty = y + Math.floor((m - 1 + 3) / 12);
  const tm = ((m - 1 + 3) % 12) + 1;
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return `${ty}年${tm}月${Math.min(d, last)}日`;
}

const PLANS: Plan[] = [
  {
    id: 'corporate',
    name: '企業プレミアム枠',
    short: '企業',
    who: '会社の方',
    give: 'しごときっぷを出す',
    price: '30,000',
    per: 'event',
    target: '社数はイベントごと',
    unit: '社',
    lead: '求人と職場見学の案内を出し、若い人の匿名の質問に答えられます。会場でのCM放映なども付きます。',
    includes: '店舗ローカル枠・ファンサポーター枠の特典もすべて含みます',
    features: [
      '**求人情報の掲載**（AIの3行要約つき・マイページから申請）',
      '求人への**匿名の質問**に回答',
      '職場見学・社員と話す会などを案内する**見学きっぷの掲載**（マイページから申請）',
      'イベント会場メインビジョンでの**CM放映**（マイページから相談）',
      '企業PR**ショート動画の制作**（採用活動にも使えます・マイページから相談）',
      '開催後3か月、**公式LINEなどで紹介**',
      'Webサイトへの**企業ロゴ／名称の掲載**',
    ],
  },
  {
    id: 'store',
    name: '店舗ローカル枠',
    short: '店舗',
    who: 'お店の方',
    give: 'お店きっぷを出す',
    price: '10,000',
    per: 'event',
    target: '店数はイベントごと',
    unit: '店',
    lead: 'ライブに入場した人のLINEに、お店のクーポンを届けます。ライブの3か月後まで使えます。',
    includes: 'ファンサポーター枠の特典もすべて含みます',
    features: [
      '協賛したライブの入場者向け**LINEクーポン**の掲載（ライブの3か月後まで使えます・マイページから申請）',
      '開催後3か月、**公式LINEなどで紹介**',
      '会場メインビジョンでの**店名掲載**',
    ],
  },
  {
    id: 'fan',
    name: 'ファンサポーター枠',
    short: 'ファン',
    who: '個人の方',
    give: 'ファンとして応援する',
    price: '500',
    per: 'month',
    target: '200人が目標',
    unit: '人',
    lead: '登別に、若い人が主役になれる場所をつくり続けるための応援枠です。',
    includes: '',
    features: [
      '**スポンサー先行販売**でチケットを先に買える',
      '当日の**ライブ配信**（YouTube限定公開のリンクをマイページでお知らせ）',
      '出演募集の開始を**LINEでいち早くお知らせ**（一般告知より先に応募できます）',
      '公式サイトに**お名前を掲示**',
    ],
  },
];

// 使う人のアプリ。求人と見学はLINEの外でも見られるので、アプリのページを直接開く
const LIFF_URL = 'https://liff.line.me/2012539866-QYeWMdED';
const JOBS_URL = 'https://toyama-line-ticket-coupon.vercel.app/jobs';

// 3つのきっぷ（同じ大きさで並べる。名前は仮）
const KIPPU = [
  {
    id: 'work',
    name: 'しごときっぷ',
    title: '会社を知る',
    body: '求人を3行で読み、匿名で質問し、見学に申し込めます。',
    note: 'チケットがなくても見られます。',
    link: '求人と見学を見る',
    href: JOBS_URL,
    face: 'bg-brand-glow text-[#06283a]',
  },
  {
    id: 'shop',
    name: 'お店きっぷ',
    title: 'お店に寄る',
    body: '入場したライブに協賛するお店で、クーポンが使えます。',
    note: '各店1回ずつ、ライブの3か月後まで。LINEで開きます。',
    link: 'クーポンを見る',
    href: `${LIFF_URL}/?tab=coupons`,
    face: 'bg-accent text-[#2b2100]',
  },
  {
    id: 'event',
    name: 'イベントきっぷ',
    title: 'ライブに行く',
    body: 'LINEで買って、スマホを見せて入場します。',
    note: '若い人が主役のライブを、登別で開いています。LINEで開きます。',
    link: 'ライブを見る',
    href: LIFF_URL,
    face: 'bg-brand text-white',
  },
] as const;

// プランのカードにつける、きっぷの色の印
const PLAN_CHIP: Record<TierType, string> = { corporate: 'bg-brand-glow', store: 'bg-accent', fan: 'bg-line-strong' };

export default function SponsorHubPage() {
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  // 協賛を受け付けているイベント（企業・お店の枠の残りはイベントごと）。null＝読み込み中
  const [sponsorEvents, setSponsorEvents] = useState<SponsorEvent[] | null>(null);
  const [eventId, setEventId] = useState('');

  const [applicantName, setApplicantName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [email, setEmail] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'card' | 'invoice'>('card');
  const [industry, setIndustry] = useState('');
  const [address, setAddress] = useState('');
  const [contactNote] = useState('');

  const dialogRef = useRef<HTMLDivElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);

  const fetchSponsors = async () => {
    const { data, error } = await supabase
      .from('sponsors')
      .select('id, tier, display_name, created_at')
      .eq('status', 'active')
      .eq('is_public', true)
      .order('created_at', { ascending: false });
    if (!error && data) setSponsors(data as Sponsor[]);
  };

  useEffect(() => {
    fetch('/api/availability', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => setSponsorEvents(j.events ?? []))
      .catch(() => setSponsorEvents([]));
  }, []);

  useEffect(() => {
    fetchSponsors();
    const channel = supabase
      .channel('realtime-sponsors')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sponsors' }, () => {
        fetchSponsors();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // 申込フォームを開いている間：背景のスクロールを止め、Escで閉じ、最初の欄にフォーカス
  useEffect(() => {
    if (!selectedPlan) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = window.setTimeout(() => firstFieldRef.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) setSelectedPlan(null);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [selectedPlan, loading]);

  const openModal = (plan: Plan) => {
    setSelectedPlan(plan);
    setPaymentMethod('card');
    setErrorMsg('');
    // 企業・お店：残りのあるイベントが1つだけなら、最初から選んでおく
    const open = (sponsorEvents ?? []).filter((e) => plan.per === 'event' && e.remaining[plan.id as 'corporate' | 'store'] > 0);

    setEventId(open.length === 1 ? open[0].id : '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tier: selectedPlan.id,
          eventId: selectedPlan.per === 'event' ? eventId : undefined,
          applicantName,
          displayName,
          isPublic,
          email,
          paymentMethod,
          industry,
          address,
          contactNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'お申し込みを完了できませんでした。時間をおいてもう一度お試しください');
      if (data.url) window.location.href = data.url;
    } catch (err: any) {
      setErrorMsg(err.message);
      setLoading(false);
    }
  };

  const byTier = (t: TierType) => sponsors.filter((s) => s.tier === t);
  const isBusiness = selectedPlan?.id === 'corporate' || selectedPlan?.id === 'store';
  const selectedEvent = sponsorEvents?.find((e) => e.id === eventId);

  return (
    <div className="min-h-screen text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-paper focus:px-4 focus:py-2">
        本文へ移動
      </a>

      <header className="glass sticky top-0 z-40 border-b border-line">
        <div className="mx-auto flex h-[52px] max-w-6xl items-center justify-between gap-4 px-4">
          <Link href="/" className="shrink-0 text-[17px] [&_img]:h-5 sm:[&_img]:h-6">
            <Wordmark />
          </Link>
          <nav aria-label="ページ内" className="flex items-center gap-1 sm:gap-4">
            {[
              ['#work', 'しごと'],
              ['#shop', 'お店'],
              ['#event', 'イベント'],
            ].map(([href, label]) => (
              <a key={href} href={href} className="hidden px-2 py-2 text-[13px] text-ink-2 hover:text-ink md:inline-block">
                {label}
              </a>
            ))}
            <Link href="/mypage" className="hidden whitespace-nowrap px-1 py-2 text-[13px] text-ink-2 hover:text-ink min-[380px]:inline-block sm:px-2">
              マイページ
            </Link>
            <a href="#plans" className={`${buttonClass('primary', 'sm')} whitespace-nowrap max-sm:!px-3 max-sm:!text-[14px]`}>
              きっぷを出す
            </a>
          </nav>
        </div>
      </header>

      <main id="main">
        {/* ヒーロー：下の3枚のきっぷが、この面に重なる */}
        <section className="bg-[#0b1b3f] text-white">
          <div className="mx-auto max-w-6xl px-4 pt-14 pb-28 sm:pt-20 sm:pb-32">
            <h1 className="text-[36px] font-semibold leading-[1.2] tracking-tight sm:text-[64px] sm:leading-[1.15]">
              <span className="inline-block">知らないまま、</span>
              <span className="inline-block">町を出る前に。</span>
            </h1>
            <p className="mt-6 max-w-[38em] text-[17px] leading-[1.75] text-[#dfe6f7] sm:text-[19px]">
              登別にどんな会社やお店があるか、どれだけ知っていますか。まちきっぷは、会いに行く理由を3つのきっぷにしてLINEに届けます。
            </p>
          </div>
        </section>

        {/* 3つのきっぷ */}
        <section aria-label="3つのきっぷ" className="mx-auto -mt-16 max-w-6xl px-4 pb-16 sm:pb-24">
          <ul className="space-y-4">
            {KIPPU.map((k) => (
              <li key={k.id} id={k.id} className="card scroll-mt-20 overflow-hidden md:flex">
                <div
                  className={`flex flex-col justify-center border-b-[3px] border-dashed border-surface px-7 py-6 md:w-[290px] md:shrink-0 md:border-b-0 md:border-r-[3px] ${k.face}`}
                >
                  <p className="text-[15px] font-semibold">{k.name}</p>
                  <h2 className="mt-1 text-[28px] font-semibold leading-tight">{k.title}</h2>
                </div>
                <div className="flex flex-1 flex-col gap-x-8 gap-y-3 px-7 py-6 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="text-[17px] leading-relaxed">{k.body}</p>
                    <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{k.note}</p>
                  </div>
                  <a
                    href={k.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] shrink-0 items-center text-[16px] font-semibold text-brand underline underline-offset-4 hover:text-brand-hover"
                  >
                    {k.link}
                  </a>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-6 max-w-[44em] text-[17px] leading-[1.8]">イベントは、町と出会う入口のひとつです。</p>
        </section>

        {/* 料金プラン */}
        <section id="plans" className="scroll-mt-16 pb-16 sm:pb-24">
          <div className="mx-auto max-w-6xl px-4">
            <Headline lead="きっぷを出す側になる。" rest="会社とお店はイベントごとに。" />
          </div>
          <div className="mx-auto mt-8 max-w-6xl px-4" style={{ ['--notch-bg' as string]: 'var(--surface)' }}>
            <div className="grid gap-5 lg:grid-cols-3">
              {PLANS.map((plan) => {
                const bizTier = plan.per === 'event' ? (plan.id as 'corporate' | 'store') : null;
                // この枠を募集しているイベント（上限が1以上）
                const recruiting = bizTier !== null && sponsorEvents ? sponsorEvents.filter((e) => e.caps[bizTier] > 0) : [];
                const noEvents = bizTier !== null && sponsorEvents !== null && recruiting.length === 0;
                const full = bizTier !== null && recruiting.length > 0 && recruiting.every((e) => e.remaining[bizTier] === 0);
                return (
                  <Tilt
                    as="article"
                    key={plan.id}
                    touch={false}
                    max={4}
                    id={`plan-${plan.id}`}
                    aria-labelledby={`plan-${plan.id}-name`}
                    className={`card flex h-full scroll-mt-24 flex-col ${plan.id === 'fan' ? 'order-2 lg:col-span-3' : ''}`}
                  >
                    <div className={`metal-surface ${TIER_METAL[plan.id]} rounded-t-card px-8 pt-8 pb-6`}>
                      <div className="flex items-start justify-between gap-3">
                        <p className="flex items-center gap-2 text-[14px] font-semibold">
                          <span aria-hidden className={`h-3.5 w-[22px] rounded ${PLAN_CHIP[plan.id]}`} />
                          {plan.who}
                        </p>
                        {full ? <Badge tone="danger">満枠</Badge> : <Badge tone="neutral">{plan.target}</Badge>}
                      </div>
                      <h3 id={`plan-${plan.id}-name`} className="mt-3 text-[24px] font-semibold leading-snug">
                        {plan.give}
                        <span className="mt-0.5 block text-[14px] font-medium text-ink-2">{plan.name}</span>
                      </h3>
                      <p className="mt-4 flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
                        <span className="num text-[40px] font-semibold leading-none tracking-tight sm:text-[48px]">¥{plan.price}</span>
                        <span className="whitespace-nowrap text-[15px] text-ink-2">{plan.per === 'event' ? '／1イベント（税込）' : '／月（税込）'}</span>
                      </p>
                      <p className="mt-5 text-[17px] leading-relaxed text-ink-2">{plan.lead}</p>
                    </div>

                    <div className="ticket-perf mx-0" />

                    <div className="flex flex-1 flex-col px-8 pt-6 pb-8">
                      {plan.includes && <p className="text-[15px] font-semibold text-brand">{plan.includes}</p>}
                      <ul className={`${plan.includes ? 'mt-4' : ''} ${plan.id === 'fan' ? 'grid gap-3 lg:grid-cols-2' : 'space-y-3'}`}>
                        {plan.features.map((f) => (
                          <li key={f} className="flex items-start gap-3 text-[15px] leading-relaxed">
                            <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-brand" strokeWidth={2.6} />
                            <span>{rich(f)}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="mt-auto pt-8">
                        {noEvents ? (
                          <p className="rounded-ctl bg-surface px-4 py-3 text-center text-[15px] leading-relaxed text-ink-2">
                            いま協賛を受け付けているイベントはありません。次のイベントが決まったら、ここから申し込めます。
                          </p>
                        ) : full ? (
                          <p className="rounded-full bg-surface px-4 py-3 text-center text-[15px] text-ink-2">満枠のため、受付を止めています</p>
                        ) : (
                          <Button block onClick={() => openModal(plan)}>
                            {plan.short}枠で申し込む
                          </Button>
                        )}
                      </div>
                    </div>
                  </Tilt>
                );
              })}
              {/* 3枚目のきっぷ（申し込みはまだ受け付けていない） */}
              <article className="card flex flex-col p-8 order-1">
                <p className="flex items-center gap-2 text-[14px] font-semibold">
                  <span aria-hidden className="h-3.5 w-[22px] rounded bg-brand" />
                  主催者の方
                </p>
                <h3 className="mt-3 text-[24px] font-semibold leading-snug">イベントきっぷを出す</h3>
                <p className="mt-4 text-[17px] leading-relaxed text-ink-2">
                  チケットの販売と入場の受付です。いまは外山企画が開くイベントで使っています。
                </p>
                <p className="mt-auto pt-8 text-[15px] leading-relaxed text-ink-2">ほかの主催者への提供は、まだ始めていません。</p>
              </article>
            </div>
            <p className="mt-6 text-[15px] leading-relaxed text-ink-2">
              企業・お店の協賛は<Em>イベント1回ごとのお支払い</Em>で、自動で続くことはありません。特典は、お支払いからフォロー終了日（開催日の3か月後）まで使えます。上の枠は、下の枠の特典もすべて使えます。企業・お店は<Em>請求書払い</Em>も選べます。ファンサポーター枠は、マイページから<Em>いつでも解約</Em>できます。
            </p>
          </div>
        </section>

        {/* サポーター一覧 */}
        <section id="supporters" className="scroll-mt-16 pb-24">
          <div className="mx-auto max-w-6xl px-4">
            <Headline lead="パートナーの皆さん。" rest="登別を一緒に支えています。" />
            <p className="mt-3 text-[15px] text-ink-2">お名前の掲載に同意いただいた方だけを載せています。</p>
            <div className="mt-8 grid gap-5 lg:grid-cols-3">
              {[
                { tier: 'corporate' as TierType, title: '企業スポンサー', unit: '社', empty: '第1号の企業スポンサーを募集しています。' },
                { tier: 'store' as TierType, title: '店舗スポンサー・クーポン加盟店', unit: '店', empty: '加盟店を募集しています。' },
                { tier: 'fan' as TierType, title: 'ファンサポーター', unit: '名', empty: '月500円から、お名前が公式サイトに載ります。' },
              ].map((g) => {
                const list = byTier(g.tier);
                return (
                  <div key={g.tier} className="card p-8">
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="flex items-center gap-2 text-[19px] font-semibold"><span className={`metal-dot ${TIER_METAL[g.tier]}`} aria-hidden />{g.title}</h3>
                      <span className="text-[15px] text-ink-2">
                        <span className="num text-[28px] font-semibold text-ink">{list.length}</span> {g.unit}
                      </span>
                    </div>
                    {list.length === 0 ? (
                      <p className="mt-4 text-[15px] leading-relaxed text-ink-2">{g.empty}</p>
                    ) : (
                      <ul className="mt-4 divide-y divide-line">
                        {list.map((sp) => (
                          <li key={sp.id} className="py-3 text-[17px]">
                            {sp.display_name}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto max-w-6xl px-4 py-8 text-[12px] leading-relaxed text-ink-2">
          <p>まちきっぷは外山企画が運営しています。料金はすべて税込です。チケットの購入と入場特典クーポンは、外山企画の公式LINEから利用できます。</p>
          <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p>Copyright © {new Date().getFullYear()} 外山企画（北海道登別市）</p>
            <nav aria-label="フッター" className="flex flex-wrap gap-x-5 gap-y-1">
              <Link href="/perform" className="py-1 hover:underline">
                出演応募
              </Link>
              <Link href="/mypage" className="py-1 hover:underline">
                マイページ・解約
              </Link>
              <Link href="/privacy" className="py-1 hover:underline">
                プライバシーポリシー
              </Link>
              <Link href="/tokushoho" className="py-1 hover:underline">
                特定商取引法に基づく表記
              </Link>
            </nav>
          </div>
        </div>
      </footer>

      {/* 申込フォーム（PCは中央のダイアログ、スマホは全画面） */}
      {selectedPlan && (
        <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-[rgba(0,0,0,0.4)] backdrop-blur-sm sm:items-center sm:p-6">
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="apply-title"
            className="flex h-[100dvh] w-full flex-col bg-paper sm:h-auto sm:max-h-[90vh] sm:max-w-xl sm:rounded-card sm:shadow-card-hover"
          >
            <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-8 sm:py-6">
              <div>
                <p className="text-[13px] text-ink-2">{selectedPlan.per === 'event' ? 'イベントへの協賛のお申し込み' : 'スポンサーのお申し込み'}</p>
                <h2 id="apply-title" className="text-[24px] font-semibold">
                  {selectedPlan.name}
                  <span className="ml-2 text-base font-normal text-ink-2">
                    {selectedPlan.per === 'event' ? '1イベント' : '月額'} <span className="num text-lg font-semibold text-ink">¥{selectedPlan.price}</span>（税込）
                  </span>
                </h2>
              </div>
              <button
                type="button"
                onClick={() => !loading && setSelectedPlan(null)}
                aria-label="閉じる"
                className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface text-ink-2 hover:bg-line"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 space-y-7 overflow-y-auto overscroll-contain px-5 py-6 sm:px-8">
                {selectedPlan.per === 'event' && (
                  <fieldset>
                    <legend className="text-[15px] font-semibold text-ink">
                      どのライブに協賛しますか<span className="ml-1 text-danger">*</span>
                    </legend>
                    <p className="mt-1 text-sm leading-relaxed text-ink-2">
                      協賛はライブ1回ごとです。選んだライブの会場とLINEで紹介し、開催後3か月は公式LINEなどで紹介を続けます。
                    </p>
                    <div className="mt-3 space-y-3">
                      {(sponsorEvents ?? [])
                        .filter((ev) => ev.caps[selectedPlan.id as 'corporate' | 'store'] > 0)
                        .map((ev) => {
                          const t = selectedPlan.id as 'corporate' | 'store';
                          const left = ev.remaining[t];
                          const full = left === 0;
                          const checked = eventId === ev.id;
                          return (
                            <label
                              key={ev.id}
                              className={`block rounded-ctl border-2 p-4 transition-colors ${
                                full
                                  ? 'cursor-not-allowed border-line bg-surface opacity-60'
                                  : checked
                                    ? 'cursor-pointer border-brand bg-brand-soft'
                                    : 'cursor-pointer border-line bg-paper hover:border-line-strong'
                              } has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand has-[:focus-visible]:ring-offset-2`}
                            >
                              <input
                                type="radio"
                                name="eventId"
                                value={ev.id}
                                checked={checked}
                                disabled={full}
                                required
                                onChange={() => setEventId(ev.id)}
                                className="sr-only"
                              />
                              <span className="flex items-start justify-between gap-3">
                                <span className="min-w-0">
                                  <span className="block text-[13px] font-semibold text-brand">{fmtEventDate(ev.starts_at)} 開催</span>
                                  <span className="mt-0.5 block text-[17px] font-semibold leading-snug text-ink">{ev.title}</span>
                                  <span className="mt-1 block text-sm text-ink-2">{ev.venue}</span>
                                </span>
                                <span
                                  aria-hidden
                                  className={`mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                                    checked ? 'border-brand bg-brand text-white' : 'border-line-strong bg-paper'
                                  }`}
                                >
                                  {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                                </span>
                              </span>
                              <span className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
                                <span>{full ? <span className="font-semibold text-danger">満枠</span> : <>残り <span className="num font-semibold text-ink">{left}</span>{selectedPlan.unit}（{ev.caps[t]}{selectedPlan.unit}まで）</>}</span>
                                <span>申込締切 {fmtEventDate(ev.deadline)}</span>
                                <span>フォロー {fmtFollowEnd(ev.starts_at)}まで</span>
                              </span>
                            </label>
                          );
                        })}
                    </div>
                    {!eventId && <p className="mt-2 text-sm text-ink-2">ライブを1つ選んでください。お支払いは1回だけで、自動で続くことはありません。</p>}
                  </fieldset>
                )}

                <Field
                  label={selectedPlan.id === 'fan' ? 'お名前（本名）' : '法人名・店舗名'}
                  htmlFor="applicantName"
                  required
                  hint={selectedPlan.id === 'fan' ? '記入例：登別 太郎' : '記入例：株式会社〇〇、居酒屋〇〇'}
                >
                  <input
                    ref={firstFieldRef}
                    id="applicantName"
                    type="text"
                    required
                    autoComplete={selectedPlan.id === 'fan' ? 'name' : 'organization'}
                    value={applicantName}
                    onChange={(e) => setApplicantName(e.target.value)}
                    className="field-input"
                  />
                </Field>

                <Field
                  label="サイト・会場に載せるお名前"
                  htmlFor="displayName"
                  optional
                  hint="ニックネームでも大丈夫です。空欄なら上のお名前を載せます。"
                >
                  <input
                    id="displayName"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="field-input"
                  />
                  <label className="mt-3 flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px]">
                    <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
                    公式サイトとイベント会場にお名前を載せる
                  </label>
                </Field>

                <Field
                  label="メールアドレス"
                  htmlFor="email"
                  required
                  hint="領収書やご案内を送ります。マイページへのログインにも使います。"
                >
                  <input
                    id="email"
                    type="email"
                    required
                    autoComplete="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="field-input"
                  />
                </Field>

                {isBusiness && (
                  <>
                    <Field label="業種" htmlFor="industry" optional hint="記入例：飲食店、建設業">
                      <input id="industry" type="text" value={industry} onChange={(e) => setIndustry(e.target.value)} className="field-input" />
                    </Field>
                    <Field label="お店・事業所のエリア" htmlFor="address" optional hint="記入例：登別市中央町、幌別町">
                      <input id="address" type="text" value={address} onChange={(e) => setAddress(e.target.value)} className="field-input" />
                    </Field>

                    <fieldset>
                      <legend className="text-[15px] font-semibold">お支払い方法</legend>
                      <div className="mt-2 grid gap-3">
                        {[
                          { v: 'card' as const, t: 'クレジットカード', d: 'このイベント1回分のお支払い。すぐに特典が使えます。' },
                          { v: 'invoice' as const, t: '請求書払い', d: '1回分の請求書をメールでお送りします（14日以内、開催が近いときは開催の前日までにお支払い）。お支払いの確認後に特典が使えます。' },
                        ].map((o) => (
                          <label
                            key={o.v}
                            className={`flex cursor-pointer items-start gap-3 rounded-ctl border px-4 py-3 ${
                              paymentMethod === o.v ? 'border-brand bg-brand-soft shadow-[0_0_0_1px_var(--brand)]' : 'border-line bg-paper hover:bg-surface'
                            }`}
                          >
                            <input
                              type="radio"
                              name="paymentMethod"
                              className="mt-1"
                              checked={paymentMethod === o.v}
                              onChange={() => setPaymentMethod(o.v)}
                            />
                            <span>
                              <span className="block font-semibold">{o.t}</span>
                              <span className="block text-sm text-ink-2">{o.d}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  </>
                )}
              </div>

              <div className="border-t border-line px-5 py-4 sm:px-8 sm:py-5">
                {errorMsg && (
                  <Notice tone="danger" className="mb-3">
                    {errorMsg}
                  </Notice>
                )}
                <Button type="submit" block disabled={loading || (selectedPlan.per === 'event' && !eventId)}>
                  {loading
                    ? '手続きの画面へ移動しています…'
                    : paymentMethod === 'invoice' && isBusiness
                      ? '請求書を発行して申し込む'
                      : 'カード決済の画面へ進む'}
                </Button>
                <p className="mt-2 text-center text-xs text-ink-2">
                  お申し込みの前に
                  <Link href="/tokushoho" className="mx-1 underline underline-offset-2" target="_blank">
                    特定商取引法に基づく表記
                  </Link>
                  と
                  <Link href="/privacy" className="mx-1 underline underline-offset-2" target="_blank">
                    プライバシーポリシー
                  </Link>
                  をご確認ください。
                </p>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
