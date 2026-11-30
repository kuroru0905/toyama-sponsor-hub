'use client';

// 管理画面：横スクロールの掲示（契約中の企業・店舗に加えて、管理者が足す掲示）
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ExternalLink, RefreshCw } from 'lucide-react';
import { useAdmin } from '../AdminShell';
import { Button, Field, Notice } from '@/components/ui';
import LogoEditor from '@/app/mypage/LogoEditor';
import BannerOrder, { OrderPartner } from './BannerOrder';

type Extra = { id: string; name: string; isActive: boolean; logoUrl: string | null; websiteUrl: string | null };

export default function AdminBannerPage() {
  const { token } = useAdmin();
  const auth = { Authorization: `Bearer ${token}` };
  const [extras, setExtras] = useState<Extra[]>([]);
  const [live, setLive] = useState<OrderPartner[]>([]);
  const [savingOrder, setSavingOrder] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  // 追加フォーム
  const [name, setName] = useState('');
  const [site, setSite] = useState(''); // ロゴを押したときに開くホームページ（任意）
  const [editUrlId, setEditUrlId] = useState<string | null>(null); // URLを直している足した掲示
  const [urlDraft, setUrlDraft] = useState('');
  const [pending, setPending] = useState<File | null>(null); // 大きさ調整中の画像
  const [logo, setLogo] = useState<File | null>(null); // 調整済みのロゴ
  const [logoPreview, setLogoPreview] = useState('');
  const [adding, setAdding] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [a, b] = await Promise.all([
        fetch('/api/admin/banner-extras', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json()),
        // 管理画面はサイトの一時保存を通さず、毎回データベースの最新を見る
        fetch('/api/admin/banner-order', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }).then((r) => r.json()),
      ]);
      if (a.error) setMsg({ tone: 'danger', text: a.error });
      else if (b.error) setMsg({ tone: 'danger', text: b.error });
      setExtras(a.extras ?? []);
      setLive(b.partners ?? []);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!logo) return setLogoPreview('');
    const u = URL.createObjectURL(logo);
    setLogoPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [logo]);

  const pick = (file: File) => {
    setMsg(null);
    if (fileRef.current) fileRef.current.value = '';
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setMsg({ tone: 'danger', text: '画像は PNG・JPEG・WebP のいずれかにしてください' });
    if (file.size > 10 * 1024 * 1024) return setMsg({ tone: 'danger', text: '画像は10MB以内にしてください' });
    setPending(file);
  };

  const add = async () => {
    setMsg(null);
    const n = name.trim();
    if (!n) return setMsg({ tone: 'danger', text: '掲示する名前を入力してください' });
    setAdding(true);
    try {
      const fd = new FormData();
      fd.append('name', n);
      if (logo) fd.append('file', logo);
      if (site.trim()) fd.append('url', site.trim());
      const res = await fetch('/api/admin/banner-extras', { method: 'POST', headers: auth, body: fd });
      const j = await res.json();
      if (!res.ok) return setMsg({ tone: 'danger', text: j.error || '追加に失敗しました' });
      setName('');
      setSite('');
      setLogo(null);
      setMsg({ tone: 'ok', text: `「${n}」を横スクロールに追加しました。列の最後に付きます。1〜2分でサイトとLINEアプリに反映されます。` });
      load();
    } finally {
      setAdding(false);
    }
  };

  // 足した掲示のホームページを直す（空ならリンクを外す）
  const saveUrl = async (e: Extra, value: string) => {
    setMsg(null);
    setBusyId(e.id);
    try {
      const res = await fetch(`/api/admin/banner-extras/${e.id}`, {
        method: 'PATCH',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteUrl: value }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg({ tone: 'danger', text: j.error || '保存に失敗しました' });
      setExtras((xs) => xs.map((x) => (x.id === e.id ? { ...x, websiteUrl: j.websiteUrl ?? null } : x)));
      setEditUrlId(null);
      setMsg({
        tone: 'ok',
        text: j.websiteUrl ? `「${e.name}」のリンクを保存しました。1〜2分でサイトとLINEアプリに反映されます。` : `「${e.name}」のリンクを外しました。`,
      });
    } finally {
      setBusyId(null);
    }
  };

  const toggle = async (e: Extra) => {
    setMsg(null);
    setBusyId(e.id);
    try {
      const res = await fetch(`/api/admin/banner-extras/${e.id}`, {
        method: 'PATCH',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !e.isActive }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg({ tone: 'danger', text: j.error || '更新に失敗しました' });
      setExtras((xs) => xs.map((x) => (x.id === e.id ? { ...x, isActive: !e.isActive } : x)));
      load();
    } finally {
      setBusyId(null);
    }
  };

  // 並び順の保存（BannerOrder から呼ばれる）。失敗したら false を返して元の順に戻してもらう
  const saveOrder = async (order: OrderPartner[]): Promise<boolean> => {
    setMsg(null);
    setSavingOrder(true);
    try {
      const res = await fetch('/api/admin/banner-order', {
        method: 'PUT',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: order.map((p) => ({ kind: p.tier === 'extra' ? 'extra' : 'sponsor', id: p.id })) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ tone: 'danger', text: j.error || '並び順の保存に失敗しました' });
        if (res.status === 409) load();
        return false;
      }
      setLive(order);
      setMsg({ tone: 'ok', text: '並び順を保存しました。1〜2分でサイトとLINEアプリに反映されます。' });
      return true;
    } catch {
      setMsg({ tone: 'danger', text: '並び順の保存に失敗しました。通信状況を確かめて、もう一度動かしてください' });
      return false;
    } finally {
      setSavingOrder(false);
    }
  };

  const remove = async (e: Extra) => {
    setMsg(null);
    setBusyId(e.id);
    try {
      const res = await fetch(`/api/admin/banner-extras/${e.id}`, { method: 'DELETE', headers: auth });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg({ tone: 'danger', text: j.error || '削除に失敗しました' });
      setExtras((xs) => xs.filter((x) => x.id !== e.id));
      setMsg({ tone: 'ok', text: `「${e.name}」を削除しました。1〜2分でサイトとLINEアプリからも消えます。` });
      load();
    } finally {
      setBusyId(null);
      setConfirmId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink sm:text-2xl">横スクロール</h1>
          <p className="mt-1 text-sm text-ink-2">サイト上部を流れる掲示です。契約中の企業・店舗枠に加えて、ここで掲示を足せます（ファン枠は出しません）。</p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-paper px-3 py-2 text-sm text-ink hover:bg-surface"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          最新にする
        </button>
      </div>

      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      {/* 今サイトに流れている順（ドラッグで並べ替え）。ふだんは畳んでおき、押すと開く */}
      <details className="group rounded-panel bg-paper shadow-card">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-panel p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block text-base font-semibold text-ink">流れる順番（{live.length}件）</span>
            <span className="mt-0.5 block text-sm text-ink-2">
              {live.length === 0 ? 'まだ何も流れていません' : live.map((p) => p.name).join(' → ')}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-brand">
            <span className="group-open:hidden">並べ替える</span>
            <span className="hidden group-open:inline">閉じる</span>
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
          </span>
        </summary>
        <div className="border-t border-line px-5 pb-5 pt-3">
          {loading && live.length === 0 ? (
            <p className="text-sm text-ink-2">読み込み中…</p>
          ) : live.length === 0 ? (
            <p className="text-sm text-ink-2">まだ何も流れていません。</p>
          ) : (
            <BannerOrder partners={live} saving={savingOrder} onSave={saveOrder} />
          )}
        </div>
      </details>

      {/* 追加 */}
      <section className="space-y-5 rounded-panel bg-paper p-5 shadow-card">
        <h2 className="text-base font-semibold text-ink">掲示を足す</h2>
        <Notice tone="warn">
          実在する会社やお店を載せるときは、先方から掲載の了承をもらってからにしてください。了承のない名前やロゴは、見た人に「スポンサーをしている」と受け取られてしまいます。デモ用の架空の名前なら問題ありません。
        </Notice>
        <Field htmlFor="extraName" label="掲示する名前" required hint="ロゴがないときは、この名前が流れます。ロゴがあるときは画像の代わりの文字（読み上げ用）になります。40文字まで。">
          <input id="extraName" type="text" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} className="field-input" />
        </Field>

        <div>
          <p className="text-[15px] font-semibold text-ink">
            ロゴ画像 <span className="text-xs font-medium text-ink-2">任意</span>
          </p>
          {pending ? (
            <div className="mt-3">
              <LogoEditor
                file={pending}
                name={name || 'ロゴ'}
                saving={false}
                onSave={(png) => {
                  setLogo(png);
                  setPending(null);
                }}
                onCancel={() => setPending(null)}
                onError={(text) => {
                  setPending(null);
                  setMsg({ tone: 'danger', text });
                }}
              />
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {logoPreview && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoPreview} alt="選んだロゴ" className="h-7 w-auto max-w-[140px] rounded border border-line bg-paper object-contain p-0.5" />
              )}
              <label className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-brand bg-paper px-5 text-[15px] font-medium text-brand hover:bg-brand-soft focus-within:ring-2 focus-within:ring-brand focus-within:ring-offset-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])}
                />
                {logo ? 'ロゴを選び直す' : 'ロゴを選ぶ'}
              </label>
              {logo && (
                <button type="button" onClick={() => setLogo(null)} className="text-sm font-semibold text-ink-2 hover:underline">
                  ロゴを使わない
                </button>
              )}
            </div>
          )}
        </div>

        <Field htmlFor="extraUrl" label="ホームページのURL" optional hint="ロゴや名前を押した人に、このページを開きます。空ならリンクなし。例：https://example.com">
          <input
            id="extraUrl"
            type="url"
            inputMode="url"
            maxLength={500}
            value={site}
            onChange={(e) => setSite(e.target.value)}
            className="field-input"
            placeholder="https://"
          />
        </Field>

        <Button onClick={add} disabled={adding || !!pending}>
          {adding ? '追加しています…' : '横スクロールに追加'}
        </Button>
      </section>

      {/* 足した掲示の一覧 */}
      <section className="rounded-panel bg-paper p-5 shadow-card">
        <h2 className="text-base font-semibold text-ink">足した掲示（{extras.length}件）</h2>
        {extras.length === 0 ? (
          <p className="mt-3 text-sm text-ink-2">まだありません。</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {extras.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  {e.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={e.logoUrl} alt="" className="h-7 w-auto max-w-[140px] object-contain" />
                  ) : null}
                  <span className="truncate font-semibold text-ink">{e.name}</span>
                  {!e.isActive && <span className="rounded-full border border-line px-2 py-0.5 text-xs text-ink-2">非表示</span>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggle(e)}
                    disabled={busyId === e.id}
                    className="cursor-pointer rounded-full border border-line-strong bg-paper px-3 py-1.5 text-sm font-semibold text-ink hover:bg-surface"
                  >
                    {e.isActive ? '非表示にする' : '表示する'}
                  </button>
                  {confirmId === e.id ? (
                    <span className="inline-flex items-center gap-2 rounded-ctl border border-danger-line bg-danger-soft px-2.5 py-1 text-sm">
                      ロゴごと削除します。よろしいですか？
                      <button
                        type="button"
                        onClick={() => remove(e)}
                        disabled={busyId === e.id}
                        className="cursor-pointer rounded-full bg-danger px-3 py-1 font-semibold text-white"
                      >
                        {busyId === e.id ? '削除中…' : '削除'}
                      </button>
                      <button type="button" onClick={() => setConfirmId(null)} className="cursor-pointer px-1 font-semibold text-ink-2 hover:underline">
                        やめる
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmId(e.id)}
                      className="cursor-pointer rounded-full border border-danger-line bg-paper px-3 py-1.5 text-sm font-semibold text-danger hover:bg-danger-soft"
                    >
                      削除
                    </button>
                  )}
                </div>
                {/* ロゴを押したときに開くホームページ */}
                <div className="flex w-full flex-wrap items-center gap-2 text-sm">
                  <span className="text-ink-2">HP：</span>
                  {editUrlId === e.id ? (
                    <>
                      <label className="sr-only" htmlFor={`url-${e.id}`}>
                        「{e.name}」のホームページのURL
                      </label>
                      <input
                        id={`url-${e.id}`}
                        type="url"
                        inputMode="url"
                        maxLength={500}
                        value={urlDraft}
                        onChange={(ev) => setUrlDraft(ev.target.value)}
                        placeholder="https://（空で保存するとリンクを外します）"
                        className="min-w-[200px] flex-1 rounded-ctl border border-line-strong bg-paper px-3 py-1.5 text-sm text-ink focus:border-brand focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => saveUrl(e, urlDraft)}
                        disabled={busyId === e.id}
                        className="cursor-pointer rounded-full bg-brand px-3 py-1.5 text-sm font-semibold text-white"
                      >
                        {busyId === e.id ? '保存中…' : urlDraft.trim() ? '保存' : 'リンクを外す'}
                      </button>
                      <button type="button" onClick={() => setEditUrlId(null)} className="cursor-pointer px-1 font-semibold text-ink-2 hover:underline">
                        やめる
                      </button>
                    </>
                  ) : (
                    <>
                      {e.websiteUrl ? (
                        <a
                          href={e.websiteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex max-w-[260px] items-center gap-1 truncate font-semibold text-brand underline"
                        >
                          <span className="truncate">{e.websiteUrl.replace(/^https?:\/\//, '')}</span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        </a>
                      ) : (
                        <span className="text-ink-2">なし</span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setUrlDraft(e.websiteUrl ?? '');
                          setEditUrlId(e.id);
                        }}
                        disabled={busyId === e.id}
                        className="cursor-pointer rounded-full border border-line-strong bg-paper px-3 py-1 text-xs font-semibold text-ink hover:bg-surface"
                      >
                        {e.websiteUrl ? 'URLを直す' : 'URLを入れる'}
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
