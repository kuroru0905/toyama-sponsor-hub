// 求人きっぷ：求人の共通ルール（スポンサーのマイページ・運営の管理画面の両方で使う）
//
// 法律まわりの前提（仕様）
// ・職業紹介（あっせん）をしない：応募者の情報を企業に渡す機能は作らない。応募は若者から企業へ直接
// ・年齢条件の初期値は「年齢不問」。上限年齢を付けられるのは「若年者を期間の定めのない雇用（正社員）で募集する場合」だけ。
//   そのときは雇用形態＝正社員が必須。下限年齢は入力できない（データベースの制約でも強制）
// ・掲載日・最終更新日・掲載終了日を表示する。掲載終了日を過ぎたら自動で求人ページから外す
// ・求人を出せるのは企業協賛（1回3万円）の契約中＝フォロー期間中のスポンサーだけ
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { HttpError } from '@/lib/sponsorCoupons';
import { normalizeWebsiteUrl, WebsiteUrlError } from '@/lib/websiteUrl';

export const EMPLOYMENT_TYPES = ['正社員', '契約社員', 'パート・アルバイト', '派遣社員', '業務委託', 'その他'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const AGE_UPPER_MIN = 16;
export const AGE_UPPER_MAX = 64;

export const JOB_STATUS_LABEL: Record<string, string> = {
  draft: '下書き',
  pending: '審査中',
  published: '公開中',
  rejected: '差し戻し',
  closed: '掲載終了',
};

export const CLOSED_REASON_LABEL: Record<string, string> = {
  manual: '掲載を終了しました',
  expired: '掲載終了日を過ぎました',
  contract_ended: '協賛のフォロー期間が終わりました',
};

// 求人の中身（審査の対象になる項目）
export type JobContent = {
  genre_id: string;
  title: string;
  employment_type: EmploymentType;
  description: string;
  location: string;
  wage: string;
  working_hours: string;
  holidays: string;
  requirements: string;
  age_condition: 'none' | 'youth_regular_upper_limit';
  age_upper_limit: number | null;
  age_reason: string | null;
  apply_method: 'url' | 'email' | 'phone';
  apply_target: string;
  image_path: string | null; // 求人の画像（1枚・任意）。公開中に差し替えると再審査
};

export const CONTENT_KEYS: (keyof JobContent)[] = [
  'genre_id',
  'title',
  'employment_type',
  'description',
  'location',
  'wage',
  'working_hours',
  'holidays',
  'requirements',
  'age_condition',
  'age_upper_limit',
  'age_reason',
  'apply_method',
  'apply_target',
  'image_path',
];

// 求人の画像：ロゴと同じ公開の保存場所の jobs/ フォルダ（データベースの制約と同じ形だけ受け付ける）
export const JOB_IMAGE_BUCKET = 'sponsor-logos';
export const JOB_IMAGE_PATH = /^jobs\/[0-9a-f-]{36}\/[0-9a-f]{16}\.(jpg|png|webp)$/;
export function jobImageUrl(path: string | null | undefined): string | null {
  if (!path || !JOB_IMAGE_PATH.test(path)) return null;
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${JOB_IMAGE_BUCKET}/${path}`;
}

// 画像ファイルを消す（ほかで使っていないものだけを渡すこと）
export async function removeJobImages(paths: (string | null | undefined)[]) {
  const list = Array.from(new Set(paths.filter((p): p is string => !!p && JOB_IMAGE_PATH.test(p))));
  if (list.length > 0) await supabaseAdmin.storage.from(JOB_IMAGE_BUCKET).remove(list);
}

// 公開中の求人の「変更の申請」を捨てるとき、申請に入っていた画像が今の画像と違えば、そのファイルも消す
export async function discardPendingImage(row: { image_path?: unknown; pending_changes?: unknown }) {
  const pending = (row.pending_changes as { image_path?: string | null } | null)?.image_path ?? null;
  if (pending && pending !== row.image_path) await removeJobImages([pending]);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

// 改行は残し、ほかの制御文字だけ取り除く
function cleanText(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim();
}

function textOf(body: Record<string, unknown>, key: string, label: string, max: number): string {
  const s = cleanText(body[key]);
  if (s.length > max) throw new HttpError(400, `${label}は${max}文字以内で入力してください`);
  return s;
}

// 職種名・応募資格に年齢の条件を書かせない（年齢条件の欄でだけ扱う）
// 上限年齢を付けるときに書けない、職務経験の条件（「未経験歓迎」「経験不問」は書ける）
const EXPERIENCE_WORDS = /(?<!未)経験(?!不問)|経歴(?!不問)|実務(?!経験不問)|勤務歴(?!不問)|職歴(?!不問)|[0-9０-９]+\s*年以上/;

const AGE_WORDS = /(\d{1,2}|[０-９]{1,2})\s*(歳|才|代)|若い方|若者限定|ミドル|シニア/;

// 画面から送られた求人の中身を確かめる（下書き保存のときは空欄を許す）
export async function parseJobContent(body: Record<string, unknown>): Promise<JobContent> {
  const genreId = body.genreId;
  if (!isUuid(genreId)) throw new HttpError(400, 'ジャンルを選んでください');
  const { data: genre } = await supabaseAdmin.from('job_genres').select('id, is_active').eq('id', genreId).maybeSingle();
  if (!genre || !genre.is_active) throw new HttpError(400, 'このジャンルは選べません。もう一度選んでください');

  const title = textOf(body, 'title', '職種名', 60);
  if (!title) throw new HttpError(400, '職種名を入力してください');

  const employmentType = body.employmentType;
  if (typeof employmentType !== 'string' || !(EMPLOYMENT_TYPES as readonly string[]).includes(employmentType)) {
    throw new HttpError(400, '雇用形態を選んでください');
  }

  const requirements = textOf(body, 'requirements', '応募資格', 1000);
  if (AGE_WORDS.test(title) || AGE_WORDS.test(requirements)) {
    throw new HttpError(400, '職種名・応募資格には年齢の条件を書けません。年齢は「年齢条件」の欄で選んでください');
  }

  // 年齢条件
  const ageCondition = body.ageCondition === 'youth_regular_upper_limit' ? 'youth_regular_upper_limit' : 'none';
  let ageUpperLimit: number | null = null;
  let ageReason: string | null = null;
  if (body.ageCondition !== undefined && body.ageCondition !== 'none' && body.ageCondition !== 'youth_regular_upper_limit') {
    throw new HttpError(400, '年齢条件を選んでください');
  }
  if (ageCondition === 'youth_regular_upper_limit') {
    if (employmentType !== '正社員') {
      throw new HttpError(400, '上限年齢を付けられるのは、若年者を正社員（期間の定めのない雇用）で募集する場合だけです');
    }
    const n = typeof body.ageUpperLimit === 'number' ? body.ageUpperLimit : Number(body.ageUpperLimit);
    if (!Number.isInteger(n) || n < AGE_UPPER_MIN || n > AGE_UPPER_MAX) {
      throw new HttpError(400, `上限年齢は${AGE_UPPER_MIN}〜${AGE_UPPER_MAX}歳の整数で入力してください`);
    }
    ageUpperLimit = n;
    ageReason = textOf(body, 'ageReason', '上限年齢を付ける理由', 500);
    if (!ageReason) throw new HttpError(400, '上限年齢を付ける理由を入力してください');
    // 例外（若年者の長期キャリア形成：施行規則1条の3第1項3号イ）が認められる条件の確認
    // ① 職業経験を問わない ② 新規学卒者以外も新規学卒者と同等の処遇（厚生労働省の資料より）
    if (body.ageConfirmNoExperience !== true || body.ageConfirmEqualTreatment !== true) {
      throw new HttpError(400, '上限年齢を付けるときは、「職業経験を問わない」「新卒以外の方も新卒と同等の処遇」の2つを確かめてチェックしてください');
    }
    if (EXPERIENCE_WORDS.test(requirements)) {
      throw new HttpError(400, '上限年齢を付けるときは、応募資格に職務経験の条件（「〇〇の経験」「実務〇年以上」など）を書けません');
    }
  }

  // 応募方法
  const applyMethod = body.applyMethod === 'email' || body.applyMethod === 'phone' ? body.applyMethod : 'url';
  if (body.applyMethod !== undefined && !['url', 'email', 'phone'].includes(String(body.applyMethod))) {
    throw new HttpError(400, '応募方法を選んでください');
  }
  const applyTarget = normalizeApplyTarget(applyMethod, body.applyTarget);

  return {
    genre_id: genreId,
    title,
    employment_type: employmentType as EmploymentType,
    description: textOf(body, 'description', '仕事内容', 3000),
    location: textOf(body, 'location', '勤務地', 200),
    wage: textOf(body, 'wage', '給与', 300),
    working_hours: textOf(body, 'workingHours', '勤務時間', 300),
    holidays: textOf(body, 'holidays', '休日', 300),
    requirements,
    age_condition: ageCondition,
    age_upper_limit: ageUpperLimit,
    age_reason: ageReason,
    apply_method: applyMethod,
    apply_target: applyTarget,
    // 画像は別のAPI（/image）でだけ変える。ここでは呼び出し側が今の値を入れる
    image_path: null,
  };
}

// 応募先（URL・メール・電話）を確かめて整える。空なら空のまま（申請のときに必須チェック）
export function normalizeApplyTarget(method: 'url' | 'email' | 'phone', raw: unknown): string {
  const s = cleanText(raw);
  if (!s) return '';
  if (method === 'url') {
    try {
      return normalizeWebsiteUrl(s) ?? '';
    } catch (e) {
      if (e instanceof WebsiteUrlError) throw new HttpError(400, e.message.replace('ホームページの', '応募先の'));
      throw e;
    }
  }
  if (method === 'email') {
    // mailto: に「?cc=」などを混ぜられないよう、使える文字を絞る
    if (s.length > 254 || !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(s)) {
      throw new HttpError(400, '応募先のメールアドレスが正しくありません');
    }
    return s;
  }
  // 電話：数字・ハイフン・先頭の＋だけ。数字は10〜13桁
  const phone = s.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0)).replace(/[－ー−]/g, '-');
  const digits = phone.replace(/[^\d]/g, '');
  if (!/^\+?[\d-]+$/.test(phone) || digits.length < 10 || digits.length > 13) {
    throw new HttpError(400, '応募先の電話番号が正しくありません（例：0143-00-0000）');
  }
  return phone;
}

// 申請する前に、載せるのに必要な項目がそろっているか
export function missingFields(c: JobContent): string[] {
  const miss: string[] = [];
  if (!c.description) miss.push('仕事内容');
  if (!c.location) miss.push('勤務地');
  if (!c.wage) miss.push('給与');
  if (!c.working_hours) miss.push('勤務時間');
  if (!c.holidays) miss.push('休日');
  if (!c.apply_target) miss.push('応募先');
  return miss;
}

// データベースの行から、中身だけを取り出す
export function contentOf(row: Record<string, unknown>): JobContent {
  const out = {} as Record<string, unknown>;
  CONTENT_KEYS.forEach((k) => {
    out[k] = row[k] ?? null;
  });
  return out as JobContent;
}

// ---- 日付（日本時間） ----
export function todayJst(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
// YYYY-MM-DD の日本時間 23:59:59 を返す
export function endOfDayJst(date: string): string {
  return `${date}T23:59:59+09:00`;
}
export function jstDateOf(iso: string): string {
  return new Date(new Date(iso).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

// 企業協賛のフォロー終了日（いちばん遅いもの）。契約中の企業でなければ null
export async function corporateFollowEnd(sponsorId: string): Promise<string | null> {
  const { data: s } = await supabaseAdmin.from('sponsors').select('tier, status').eq('id', sponsorId).maybeSingle();
  if (!s || s.tier !== 'corporate' || s.status !== 'active') return null;
  const { data } = await supabaseAdmin
    .from('event_sponsorships')
    .select('follow_end_date')
    .eq('sponsor_id', sponsorId)
    .eq('tier', 'corporate')
    .eq('status', 'paid')
    .order('follow_end_date', { ascending: false })
    .limit(1);
  const end = (data?.[0]?.follow_end_date as string | undefined) ?? null;
  if (!end || end < todayJst()) return null;
  return end;
}

// 掲載終了日（YYYY-MM-DD）を確かめる。空ならフォロー終了日
export function resolveExpiry(raw: unknown, followEnd: string): string {
  if (raw === undefined || raw === null || raw === '') return followEnd;
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) {
    throw new HttpError(400, '掲載終了日が正しくありません');
  }
  if (raw < todayJst()) throw new HttpError(400, '掲載終了日は今日以降にしてください');
  if (raw > followEnd) throw new HttpError(400, `掲載終了日は協賛のフォロー終了日（${followEnd}）より後にはできません`);
  return raw;
}

// Supabase は1回で1000行までなので、行動記録などは分けて全部読む
export async function fetchAllRows<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const page = 1000;
  const out: T[] = [];
  for (let from = 0; from < 200000; from += page) {
    const { data, error } = await build(from, from + page - 1);
    if (error) throw error;
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}

// ログイン中のメールアドレスの、企業協賛の契約か確かめる（契約中かどうかは問わない＝過去の求人と集計は見られる）
export async function ownCorporateSponsor(email: string, sponsorId: unknown) {
  if (typeof sponsorId !== 'string' || !sponsorId) throw new HttpError(400, '対象の契約が指定されていません');
  const { data, error } = await supabaseAdmin
    .from('sponsors')
    .select('id, tier, status, display_name')
    .eq('id', sponsorId)
    .eq('email', email)
    .maybeSingle();
  if (error) throw new HttpError(500, 'データの取得に失敗しました');
  if (!data) throw new HttpError(403, '権限がありません');
  if (data.tier !== 'corporate') throw new HttpError(403, '求人は企業協賛のご契約で掲載できます');
  return data as { id: string; tier: string; status: string; display_name: string };
}
