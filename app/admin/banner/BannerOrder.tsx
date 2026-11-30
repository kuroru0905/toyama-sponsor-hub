'use client';

// 管理画面：いま流れている順をドラッグで並べ替える
// ・つまみ（⋮⋮）をつかんで上下に動かし、離したら保存（マウス・タッチの両方）
// ・つまみにフォーカスして ↑↓ キーでも1つずつ動かせる
import React, { useEffect, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';

export type OrderPartner = { id: string; name: string; logoUrl: string | null; tier: 'corporate' | 'store' | 'extra' };

const TIER_LABEL: Record<OrderPartner['tier'], string> = { corporate: '企業枠', store: '店舗枠', extra: '追加の掲示' };

type Props = {
  partners: OrderPartner[];
  saving: boolean;
  onSave: (order: OrderPartner[]) => Promise<boolean>;
};

const sameOrder = (a: OrderPartner[], b: OrderPartner[]) => a.length === b.length && a.every((p, i) => p.id === b[i].id);

export default function BannerOrder({ partners, saving, onSave }: Props) {
  const [order, setOrderState] = useState<OrderPartner[]>(partners);
  const [dragId, setDragId] = useState<string | null>(null);
  // 画面の再描画を待たずに最新の並びを読めるよう、同じ内容を ref にも持つ
  // （速くドラッグすると、離した瞬間に途中の並びが保存されてしまうのを防ぐ）
  const orderRef = useRef<OrderPartner[]>(partners);
  const dragRef = useRef<string | null>(null);
  const setOrder = (next: OrderPartner[]) => {
    orderRef.current = next;
    setOrderState(next);
  };
  const [announce, setAnnounce] = useState('');
  const startRef = useRef<OrderPartner[]>(partners);
  const rowRefs = useRef<Record<string, HTMLLIElement | null>>({});
  const handleRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // 親から新しい一覧が来たら（読み込み・保存後）合わせる。ドラッグ中は触らない
  useEffect(() => {
    if (!dragRef.current) setOrder(partners);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partners]);

  const save = async (next: OrderPartner[], prev: OrderPartner[]) => {
    if (sameOrder(next, prev)) return;
    const ok = await onSave(next);
    if (!ok) setOrder(prev);
  };

  // つかんでいる位置から、入る場所を決める（ほかの行の真ん中より下にいくつあるか）
  const moveTo = (id: string, clientY: number) => {
    const cur = orderRef.current;
    const others = cur.filter((p) => p.id !== id);
    let target = 0;
    for (const p of others) {
      const el = rowRefs.current[p.id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY > r.top + r.height / 2) target += 1;
    }
    const moving = cur.find((p) => p.id === id);
    if (!moving) return;
    const next = [...others.slice(0, target), moving, ...others.slice(target)];
    if (!sameOrder(next, cur)) setOrder(next);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (saving || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    startRef.current = orderRef.current;
    dragRef.current = id;
    setDragId(id);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const id = dragRef.current;
    if (!id) return;
    moveTo(id, e.clientY);
    // 画面の端に近づいたら少しずつスクロール（スマホで長い一覧を動かすとき用）
    const edge = 56;
    if (e.clientY < edge) window.scrollBy(0, -12);
    else if (e.clientY > window.innerHeight - edge) window.scrollBy(0, 12);
  };

  const finish = (e: React.PointerEvent<HTMLButtonElement>, cancel: boolean) => {
    const id = dragRef.current;
    if (!id) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const prev = startRef.current;
    dragRef.current = null;
    setDragId(null);
    if (cancel) {
      setOrder(prev);
      return;
    }
    // 離した位置でもう一度入る場所を決めてから、ref の最新の並びを保存する
    moveTo(id, e.clientY);
    const final = orderRef.current;
    const moved = final.find((p) => p.id === id);
    const pos = final.findIndex((p) => p.id === id) + 1;
    if (moved && !sameOrder(final, prev)) setAnnounce(`「${moved.name}」を${pos}番目に動かしました`);
    save(final, prev);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, id: string) => {
    if (saving) return;
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const cur = orderRef.current;
    const i = cur.findIndex((p) => p.id === id);
    const j = e.key === 'ArrowUp' ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= cur.length) return;
    const prev = cur;
    const next = [...cur];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
    setAnnounce(`「${next[j].name}」を${j + 1}番目に動かしました`);
    save(next, prev);
    // 動かした行のつまみにフォーカスを残す
    requestAnimationFrame(() => handleRefs.current[id]?.focus());
  };

  return (
    <>
      <p className="mt-1 text-sm text-ink-2">
        左のつまみをつかんで上下に動かすと、離したところで保存されます（キーボードはつまみを選んで ↑↓）。上にあるものから順に流れます。新しく入った企業・お店や足した掲示は最後に付きます。
      </p>
      <ol className="mt-3 divide-y divide-line rounded-ctl border border-line" aria-busy={saving}>
        {order.map((p, i) => {
          const active = dragId === p.id;
          return (
            <li
              key={p.id}
              ref={(el) => {
                rowRefs.current[p.id] = el;
              }}
              className={`flex items-center gap-3 px-2 py-2 transition-colors ${active ? 'relative z-10 bg-brand-soft shadow-card' : 'bg-paper'}`}
            >
              <button
                type="button"
                ref={(el) => {
                  handleRefs.current[p.id] = el;
                }}
                aria-label={`「${p.name}」の順番を動かす（いま${i + 1}番目）`}
                aria-describedby="banner-order-help"
                disabled={saving}
                onPointerDown={(e) => onPointerDown(e, p.id)}
                onPointerMove={onPointerMove}
                onPointerUp={(e) => finish(e, false)}
                onPointerCancel={(e) => finish(e, true)}
                onKeyDown={(e) => onKeyDown(e, p.id)}
                style={{ touchAction: 'none' }}
                className={`flex h-11 w-9 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-wait disabled:opacity-50 ${
                  active ? 'cursor-grabbing' : 'cursor-grab'
                }`}
              >
                <GripVertical className="h-5 w-5" aria-hidden />
              </button>
              <span className="w-6 shrink-0 text-right text-sm tabular-nums text-ink-2">{i + 1}</span>
              <span className="flex min-w-0 flex-1 items-center gap-2">
                {p.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.logoUrl} alt="" draggable={false} className="h-6 w-auto max-w-[120px] select-none object-contain" />
                ) : null}
                <span className="truncate text-sm font-semibold text-ink">{p.name}</span>
              </span>
              <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-xs text-ink-2">{TIER_LABEL[p.tier]}</span>
            </li>
          );
        })}
      </ol>
      <span id="banner-order-help" className="sr-only">
        ドラッグするか、↑↓キーで順番を動かせます
      </span>
      <span className="sr-only" aria-live="polite">
        {saving ? '保存しています' : announce}
      </span>
    </>
  );
}
