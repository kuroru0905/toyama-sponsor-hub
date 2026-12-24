// 求人：企業が下書きを作り、申請し、運営が公開するまで
import { beforeEach, describe, expect, it } from 'vitest';
import { POST as createJob } from '@/app/api/mypage/jobs/route';
import { PATCH as editJob, POST as jobAction } from '@/app/api/mypage/jobs/[id]/route';
import { POST as adminAction } from '@/app/api/admin/jobs/[id]/route';
import { addEvent, addGenre, addSponsor, addSponsorship, hoursFromNow, params, request, rowOf, sql } from './support/helpers';

const COMPANY = 'company@example.com';
const ADMIN = 'admin@example.com';
let sponsor: Record<string, any>;
let form: Record<string, unknown>;

beforeEach(async () => {
  sponsor = await addSponsor();
  await addSponsorship(sponsor.id, (await addEvent()).id);
  form = {
    sponsorId: sponsor.id, genreId: (await addGenre()).id, title: '製造スタッフ', employmentType: '正社員',
    description: '食品の加工', location: '登別市', wage: '月給20万円', workingHours: '8:00〜17:00', holidays: '土日',
    requirements: '', ageCondition: 'none', applyMethod: 'phone', applyTarget: '0143-00-0000',
  };
});

async function draft(over: Record<string, unknown> = {}): Promise<string> {
  const res = await createJob(request('/api/mypage/jobs', { as: COMPANY, body: { ...form, ...over } }));
  expect(res.status).toBe(200);
  return (await res.json()).id;
}
const submit = (id: string, as = COMPANY, sponsorId = sponsor.id) => jobAction(request(`/api/mypage/jobs/${id}`, { as, body: { sponsorId, action: 'submit' } }), params(id));
const approve = async (id: string, as = ADMIN) =>
  adminAction(request(`/api/admin/jobs/${id}`, { as, body: { action: 'approve', seenUpdatedAt: (await rowOf('job_postings', id)).updated_at } }), params(id));

describe('公開までの流れ', () => {
  it('下書き→申請→運営の承認で公開され、掲載終了日はフォロー終了日を超えない', async () => {
    const id = await draft();
    expect((await rowOf('job_postings', id)).status).toBe('draft');
    expect((await submit(id)).status).toBe(200);
    expect((await rowOf('job_postings', id)).status).toBe('pending');
    // AIの鍵がなくても公開はできる（要約が付かないだけ）
    expect((await approve(id)).status).toBe(200);
    const job = await rowOf('job_postings', id);
    expect(job).toMatchObject({ status: 'published', easy_summary: null });
    const followEnd = sql('select follow_end_date from event_sponsorships');
    expect(new Date(job.expires_at).getTime()).toBeLessThanOrEqual(new Date(`${followEnd}T23:59:59+09:00`).getTime());
  });

  it('運営でない人は公開できない', async () => {
    const id = await draft();
    await submit(id);
    expect((await approve(id, COMPANY)).status).toBe(403);
    expect((await rowOf('job_postings', id)).status).toBe('pending');
  });

  it('審査画面を開いたあとに内容が変わっていたら、公開を止める', async () => {
    const id = await draft();
    await submit(id);
    const res = await adminAction(request(`/api/admin/jobs/${id}`, { as: ADMIN, body: { action: 'approve', seenUpdatedAt: hoursFromNow(-1) } }), params(id));
    expect(res.status).toBe(409);
  });

  it('公開中に直した内容は、承認されるまで求人ページに出さない', async () => {
    const id = await draft();
    await submit(id);
    await approve(id);
    const res = await editJob(request(`/api/mypage/jobs/${id}`, { method: 'PATCH', as: COMPANY, body: { ...form, wage: '月給25万円' } }), params(id));
    expect(res.status).toBe(200);
    expect(await rowOf('job_postings', id)).toMatchObject({ status: 'published', wage: '月給20万円', revision_status: 'pending', pending_changes: { wage: '月給25万円' } });
  });
});

describe('求人を出せる条件', () => {
  it('協賛の支払いが済んでいない企業は作れない', async () => {
    sql(`update event_sponsorships set status = 'pending'`);
    expect((await createJob(request('/api/mypage/jobs', { as: COMPANY, body: form }))).status).toBe(403);
  });

  it('ほかの会社の求人は申請できない', async () => {
    const id = await draft();
    const other = await addSponsor({ email: 'other@example.com', display_name: '別の会社' });
    expect((await submit(id, 'other@example.com')).status).toBe(403);
    expect((await submit(id, 'other@example.com', other.id)).status).toBe(404);
    expect((await rowOf('job_postings', id)).status).toBe('draft');
  });

  it('年齢の条件は、決められた形でしか書けない', async () => {
    const bad = [{ title: '製造スタッフ（20代歓迎）' }, { ageCondition: 'youth_regular_upper_limit', ageUpperLimit: 35, ageReason: '長期勤続のため', employmentType: 'パート・アルバイト' }];
    for (const over of bad) {
      expect((await createJob(request('/api/mypage/jobs', { as: COMPANY, body: { ...form, ...over } }))).status).toBe(400);
    }
  });
});

describe('毎日の自動の片づけ', () => {
  it('フォロー期間が終わると、求人の掲載と協賛中の状態が終わる', async () => {
    const id = await draft();
    await submit(id);
    await approve(id);
    sql('select machikippu_close_expired_job_postings()');
    expect((await rowOf('job_postings', id)).status).toBe('published');

    // 公演の日を動かすと、フォロー終了日も一緒に動く
    sql(`update live_events set starts_at = now() - interval '5 months'`);
    sql('select machikippu_close_expired_job_postings()');
    sql('select machikippu_end_finished_sponsors()');
    expect(await rowOf('job_postings', id)).toMatchObject({ status: 'closed', closed_reason: 'contract_ended' });
    expect((await rowOf('sponsors', sponsor.id)).status).toBe('ended');
  });
});
