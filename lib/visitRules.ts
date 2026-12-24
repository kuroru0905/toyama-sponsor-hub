// 見学きっぷ：画面とサーバーの両方で使う決まり（種類・守ること・状態の計算）。データベースには触らない
export const VISIT_KINDS = [
  { id: 'tour', label: '職場見学' },
  { id: 'talk', label: '社員と話す会' },
  { id: 'trial', label: '1日体験' },
  { id: 'other', label: 'その他' },
] as const;
export type VisitKind = (typeof VISIT_KINDS)[number]['id'];
export const visitKindLabel = (id: string) => VISIT_KINDS.find((k) => k.id === id)?.label ?? 'その他';

export type VisitSlot = { start: string; end: string };
export const MAX_SLOTS = 10;
export const MAX_PUBLISHED = 5; // 1社あたり、公開中の件数

// 申請のとき、企業が全部にチェックを入れる（設計案9章・10章）。高校生が来るかもしれない前提で、どのきっぷにも同じものを当てはめる
export const VISIT_RULES: string[] = [
  '採用の選考ではありません。参加したかどうかを採用に使わず、履歴書・成績・家族・本籍などを聞きません。高校生の採用活動としても使いません',
  '見学・体験が中心で、業務の指示をして働かせません。危険な機械・高所・薬品の作業はさせず、保護具が要る場所では会社が用意します',
  '社員2人以上で対応し、個室で1対1にしません。長い時間のときは途中に休憩を入れます',
  '18歳未満の参加者は、保護者の同意を会社で確かめます。授業や学校行事と重なる日時にしません',
  '場所は会社の事業所かオンラインです。酒類の提供が中心の店・夜の時間帯の飲食店・風俗営業にあたる業種ではありません',
  '事故のときの保険（賠償責任保険など）に入っています',
  '参加費は無料で、物の販売や勧誘をしません',
  '参加者への連絡は、申込のやり取りと当日の案内だけにします。個人のSNSでつながろうとせず、見学のあとに採用目的で個別に勧誘しません',
  '参加者を撮る・載せるときは、本人の同意（18歳未満は保護者の同意も）を取ります',
];

export type VisitPhase = 'open' | 'closed' | 'ended';
// 公開中のきっぷの、今の段階（申込締切と最後の日程から決まる。定期処理は使わない）
export function visitPhase(v: { slots: VisitSlot[]; apply_deadline: string | null }, now = Date.now()): VisitPhase {
  const last = Math.max(0, ...v.slots.map((s) => new Date(s.end).getTime()));
  if (last <= now) return 'ended';
  if (!v.apply_deadline || new Date(v.apply_deadline).getTime() <= now) return 'closed';
  return 'open';
}

export function fmtSlot(s: VisitSlot): string {
  const tz = { timeZone: 'Asia/Tokyo' } as const;
  const day = new Date(s.start).toLocaleDateString('ja-JP', { ...tz, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' });
  const t = (iso: string) => new Date(iso).toLocaleTimeString('ja-JP', { ...tz, hour: 'numeric', minute: '2-digit' });
  const min = Math.round((new Date(s.end).getTime() - new Date(s.start).getTime()) / 60000);
  const len = `${min >= 60 ? `${Math.floor(min / 60)}時間` : ''}${min % 60 ? `${min % 60}分` : ''}`;
  return `${day} ${t(s.start)}〜${t(s.end)}（${len}）`;
}
