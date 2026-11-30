'use client';

// 求人の画像の切り抜き：横長（16:9）の枠の中で、画像をドラッグして動かし、スライダーで拡大して、使う範囲を決める
// ・マウスでも指でも動かせる。枠を選んで矢印キーでも動かせる
// ・決めた範囲を横1200px以下のJPEGにして返す（小さい画像は引き伸ばさない）
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';

const RATIO = 16 / 9;
const OUT_W = 1200;
const MAX_ZOOM = 4;

interface Props {
  file: File;
  busy: boolean;
  onConfirm: (blob: Blob) => void;
  onCancel: () => void;
  onError: (text: string) => void;
}

export default function ImageCropper({ file, busy, onConfirm, onCancel, onError }: Props) {
  const [bmp, setBmp] = useState<ImageBitmap | null>(null);
  const [src, setSrc] = useState('');
  const [boxW, setBoxW] = useState(0);
  const [zoom, setZoom] = useState(1); // 1 = 枠いっぱい（はみ出さない最小の大きさ）
  const [center, setCenter] = useState<{ x: number; y: number }>({ x: 0, y: 0 }); // 枠の真ん中に来る、画像の上の位置（px）
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);

  // 画像を読む
  useEffect(() => {
    let alive = true;
    const url = URL.createObjectURL(file);
    setSrc(url);
    createImageBitmap(file)
      .then((b) => {
        if (!alive) return b.close();
        setBmp(b);
        setCenter({ x: b.width / 2, y: b.height / 2 });
        setZoom(1);
      })
      .catch(() => onError('画像を読み取れませんでした。別の画像でお試しください'));
    return () => {
      alive = false;
      URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  // 枠の幅を測る（画面の幅に合わせて変わる）
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    setBoxW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const boxH = boxW / RATIO;
  const iw = bmp?.width ?? 1;
  const ih = bmp?.height ?? 1;
  const cover = boxW > 0 ? Math.max(boxW / iw, boxH / ih) : 1;
  const scale = cover * zoom; // 画像1pxが画面で何pxか

  // 画像が枠からはみ出さない（すき間ができない）よう、真ん中の位置を範囲に収める
  const clamp = useCallback(
    (c: { x: number; y: number }, s: number) => {
      if (!bmp || boxW === 0) return c;
      const halfW = boxW / 2 / s;
      const halfH = boxH / 2 / s;
      return {
        x: Math.min(Math.max(c.x, halfW), iw - halfW),
        y: Math.min(Math.max(c.y, halfH), ih - halfH),
      };
    },
    [bmp, boxW, boxH, iw, ih]
  );

  // 拡大率や枠の大きさが変わったら、位置を収め直す
  useEffect(() => {
    setCenter((c) => clamp(c, scale));
  }, [clamp, scale]);

  const move = (dx: number, dy: number) => setCenter((c) => clamp({ x: c.x - dx / scale, y: c.y - dy / scale }, scale));

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    move(e.clientX - d.x, e.clientY - d.y);
    drag.current = { id: d.id, x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = boxW * 0.04;
    const map: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const m = map[e.key];
    if (!m) return;
    e.preventDefault();
    move(m[0], m[1]);
  };

  // 決めた範囲を切り抜いて、JPEGにする
  const confirm = async () => {
    if (!bmp || boxW === 0) return;
    const sw = boxW / scale;
    const sh = boxH / scale;
    const sx = center.x - sw / 2;
    const sy = center.y - sh / 2;
    const outW = Math.max(1, Math.min(OUT_W, Math.round(sw)));
    const outH = Math.max(1, Math.round(outW / RATIO));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return onError('画像を処理できませんでした');
    ctx.fillStyle = '#ffffff'; // 透明な部分は白
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, outW, outH);
    for (const q of [0.85, 0.75, 0.6]) {
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= 950 * 1024) return onConfirm(blob);
    }
    onError('画像を小さくできませんでした。別の画像でお試しください');
  };

  const left = boxW / 2 - center.x * scale;
  const top = boxH / 2 - center.y * scale;

  return (
    <div className="space-y-3 rounded-ctl border border-brand-line bg-brand-soft p-3">
      <p className="text-sm font-semibold text-ink">使う範囲を決めてください</p>
      <p className="text-sm text-ink-2">枠の中の画像をドラッグして動かし、下のスライダーで拡大できます（枠を選んで矢印キーでも動かせます）。枠に入っている部分が求人ページに出ます。</p>
      <div
        ref={boxRef}
        role="img"
        aria-label="切り抜く範囲。ドラッグか矢印キーで動かせます"
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        className="relative w-full max-w-xl cursor-grab overflow-hidden rounded-ctl bg-surface outline-none ring-brand focus-visible:ring-2 active:cursor-grabbing"
        style={{ aspectRatio: '16 / 9', touchAction: 'none' }}
      >
        {bmp && src && boxW > 0 && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt=""
            draggable={false}
            className="pointer-events-none absolute max-w-none select-none"
            style={{ left, top, width: iw * scale, height: ih * scale }}
          />
        )}
        {!bmp && <p className="absolute inset-0 flex items-center justify-center text-sm text-ink-2">読み込み中…</p>}
      </div>
      <label className="flex max-w-xl items-center gap-3 text-sm text-ink">
        <span className="shrink-0">拡大</span>
        <input
          type="range"
          min={100}
          max={MAX_ZOOM * 100}
          step={1}
          value={Math.round(zoom * 100)}
          onChange={(e) => setZoom(Number(e.target.value) / 100)}
          disabled={!bmp || busy}
          className="w-full accent-[var(--brand)]"
          aria-valuetext={`${Math.round(zoom * 100)}%`}
        />
        <span className="w-12 shrink-0 text-right tabular-nums">{Math.round(zoom * 100)}%</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={confirm} disabled={!bmp || busy}>
          {busy ? '送っています…' : 'この範囲で使う'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
          やめる
        </Button>
      </div>
    </div>
  );
}
