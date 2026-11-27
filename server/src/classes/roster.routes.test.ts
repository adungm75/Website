import { classDetailSchema, rosterImportResultSchema, XLSX_CONTENT_TYPE } from '@app/shared';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestContext } from '../../test/context';
import { browser, lastCode, signUpVerified, TEST_PASSWORD, type Browser } from '../../test/http';
import { createApp } from '../app';

const ctx = createTestContext({
  GOOGLE_CLIENT_ID: 'google-client-id',
  GOOGLE_CLIENT_SECRET: 'google-client-secret',
});
const app = createApp(ctx.container);

let teacher: Browser;
let classId: string;
let termId: string;

beforeEach(async () => {
  await ctx.reset();
  teacher = await signUpVerified(app, ctx, { email: 'tuan@example.com', name: 'Đào Minh Tuấn' });
  await ctx.prisma.user.update({
    where: { email: 'tuan@example.com' },
    data: { role: 'nguoi_day' },
  });
  const year = await ctx.prisma.academicYear.create({
    data: {
      name: '2026–2027',
      startDate: new Date('2026-08-01T00:00:00Z'),
      endDate: new Date('2027-07-31T00:00:00Z'),
    },
  });
  termId = (
    await ctx.prisma.term.create({
      data: {
        academicYearId: year.id,
        name: 'Học kì 1',
        startDate: new Date('2026-08-01T00:00:00Z'),
        endDate: new Date('2027-01-17T00:00:00Z'),
      },
    })
  ).id;
  const subject = await ctx.prisma.subject.create({ data: { code: 'CNPM', name: 'CNPM' } });
  classId = (
    await teacher
      .post('/api/classes')
      .send({ termId, subjectId: subject.id, name: 'Nhóm 01' })
      .expect(201)
  ).body.id;
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => ctx.close());

type Value = ExcelJS.CellValue;

/** An .xlsx file as a spreadsheet program would save it. */
async function workbook(rows: Value[][]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Danh sách');
  rows.forEach((row) => sheet.addRow(row));
  return Buffer.from(await book.xlsx.writeBuffer());
}

const HEADER = ['Mã sinh viên', 'Họ và tên', 'Ngày sinh', 'Email', 'Lớp sinh hoạt'];

const upload = (client: Browser, file: Buffer, id = classId) =>
  client
    .post(`/api/classes/${id}/members/import`)
    .set('Content-Type', XLSX_CONTENT_TYPE)
    .send(file);

const members = async () =>
  classDetailSchema.parse((await teacher.get(`/api/classes/${classId}`).expect(200)).body).members;

describe('US-15 · importing a class list', () => {
  it('adds people who have an account and opens accounts for the others', async () => {
    await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
    // Found by code: the account already has 2310002 but no e-mail on the list.
    await signUpVerified(app, ctx, { email: 'binh@example.com', name: 'Trần Bình' });
    await ctx.prisma.user.update({
      where: { email: 'binh@example.com' },
      data: { code: '2310002' },
    });

    const res = await upload(
      teacher,
      await workbook([
        HEADER,
        [
          2310001,
          'Nguyễn Văn An',
          new Date(Date.UTC(2005, 2, 9)),
          { text: 'an@example.com', hyperlink: 'mailto:an@example.com' },
          '23KTMT2',
        ],
        ['2310002', 'Trần Thị Bình', '10/04/2005', null, '23KTMT2'],
        ['2310003', 'Lê Văn Cường', '11/05/2005', 'cuong@example.com', '23KTMT2'],
        ['2310004', 'Phạm Thị Dung', null, null, '23KTMT2'],
      ]),
    ).expect(200);

    expect(rosterImportResultSchema.parse(res.body)).toEqual({
      added: 2,
      created: 2,
      alreadyMembers: 0,
      errors: [],
    });
    const list = await members();
    expect(list.map((member) => [member.name, member.pending])).toEqual([
      ['Lê Văn Cường', true],
      ['Nguyễn Văn An', false],
      ['Phạm Thị Dung', true],
      ['Trần Bình', false],
    ]);
    // Empty fields of existing accounts are filled from the list, nothing is overwritten.
    const an = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'an@example.com' } });
    expect(an).toMatchObject({ code: '2310001', homeClass: '23KTMT2', name: 'Nguyễn Văn An' });
    expect(an.birthDate?.toISOString().slice(0, 10)).toBe('2005-03-09');
    const pending = await ctx.prisma.user.findUniqueOrThrow({ where: { code: '2310004' } });
    expect(pending).toMatchObject({ email: null, role: 'nguoi_hoc', homeClass: '23KTMT2' });
    expect(await ctx.prisma.account.count({ where: { userId: pending.id } })).toBe(0);
  });

  it('can be uploaded again without adding anyone twice', async () => {
    const file = await workbook([HEADER, ['2310003', 'Lê Văn Cường', null, 'cuong@example.com']]);
    await upload(teacher, file).expect(200);
    const again = await upload(teacher, file).expect(200);
    expect(again.body).toEqual({ added: 0, created: 0, alreadyMembers: 1, errors: [] });
    expect(await ctx.prisma.user.count({ where: { email: 'cuong@example.com' } })).toBe(1);
  });

  it('reports wrong rows by number and imports only the good ones', async () => {
    const res = await upload(
      teacher,
      await workbook([
        HEADER,
        ['2310001', 'Nguyễn Văn An', '09/03/2005', null, null],
        ['2310002', null, '10/03/2005', null, null],
        ['2310003', 'Lê Văn Cường', '31/02/2005', null, null],
      ]),
    ).expect(200);

    expect(res.body).toEqual({
      added: 0,
      created: 1,
      alreadyMembers: 0,
      errors: [
        { row: 3, message: 'Thiếu họ tên.' },
        { row: 4, message: 'Ngày sinh không hợp lệ: "31/02/2005". Dùng dạng ngày/tháng/năm.' },
      ],
    });
    expect((await members()).map((member) => member.name)).toEqual(['Nguyễn Văn An']);
  });

  it('refuses a row whose code and e-mail point at two different people', async () => {
    await signUpVerified(app, ctx, { email: 'an@example.com', name: 'An' });
    await signUpVerified(app, ctx, { email: 'binh@example.com', name: 'Bình' });
    await ctx.prisma.user.update({
      where: { email: 'binh@example.com' },
      data: { code: '2310002' },
    });

    const res = await upload(
      teacher,
      await workbook([HEADER, ['2310002', 'An', null, 'an@example.com', null]]),
    ).expect(200);
    expect(res.body.errors).toEqual([
      { row: 2, message: 'Email và mã thuộc hai tài khoản khác nhau.' },
    ]);
    expect(await members()).toEqual([]);
  });

  it('never adds a teacher as a learner', async () => {
    const res = await upload(
      teacher,
      await workbook([HEADER, [null, 'Đào Minh Tuấn', null, 'tuan@example.com', null]]),
    ).expect(200);
    expect(res.body.errors).toEqual([
      { row: 2, message: 'Email hoặc mã này không phải của tài khoản người học.' },
    ]);
  });

  it('says what is wrong with a file it cannot use', async () => {
    const notExcel = await upload(teacher, Buffer.from('ho ten,email\nAn,an@example.com')).expect(
      400,
    );
    expect(notExcel.body.error.message).toBe('File không đọc được. Hãy dùng file Excel .xlsx.');
    const noName = await upload(
      teacher,
      await workbook([
        ['Mã', 'Email'],
        ['1', 'a@b.vn'],
      ]),
    ).expect(400);
    expect(noName.body.error.message).toBe('File cần có cột "Họ tên".');
    await teacher
      .post(`/api/classes/${classId}/members/import`)
      .set('Content-Type', XLSX_CONTENT_TYPE)
      .expect(400);
  });

  it('is for the teacher of the class, in a running term', async () => {
    const file = await workbook([HEADER, ['1', 'An', null, null, null]]);
    const other = await signUpVerified(app, ctx, { email: 'lan@example.com', name: 'Lan' });
    await ctx.prisma.user.update({
      where: { email: 'lan@example.com' },
      data: { role: 'nguoi_day' },
    });
    await upload(other, file).expect(403);

    await ctx.prisma.term.update({ where: { id: termId }, data: { status: 'da_ket_thuc' } });
    await upload(teacher, file).expect(409);
    expect(await ctx.prisma.user.count({ where: { code: '1' } })).toBe(0);
  });
});

/** Signs in as cuong@example.com through a stand-in for Google. */
async function signInWithGoogle(): Promise<Browser> {
  const claims = {
    sub: 'google-cuong',
    email: 'cuong@example.com',
    email_verified: true,
    name: 'Cường',
  };
  const idToken = [{ alg: 'RS256' }, claims]
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .concat('signature')
    .join('.');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        access_token: 'a',
        token_type: 'Bearer',
        expires_in: 3600,
        id_token: idToken,
      }),
    ),
  );
  const client = browser(app);
  const start = await client
    .post('/api/auth/sign-in/social')
    .send({ provider: 'google', callbackURL: '/lop' })
    .expect(200);
  const state = new URL(start.body.url as string).searchParams.get('state');
  const back = await client.get('/api/auth/callback/google').query({ code: 'c', state });
  expect(new URL(back.headers.location!, 'http://x').pathname).toBe('/lop');
  return client;
}

describe('US-15 · an account waiting for activation is taken over by its owner', () => {
  async function importCuong() {
    await upload(
      teacher,
      await workbook([
        HEADER,
        ['2310003', 'Lê Văn Cường', '11/05/2005', 'cuong@example.com', '23KTMT2'],
      ]),
    ).expect(200);
  }

  it('by signing up with the same address and confirming the mailed code', async () => {
    await importCuong();
    const cuong = browser(app);
    await cuong
      .post('/api/auth/sign-up/email')
      .send({ name: 'Lê Văn Cường', email: 'cuong@example.com', password: TEST_PASSWORD })
      .expect(200);
    // Not before the code: knowing the address is not enough to own the account.
    await cuong
      .post('/api/auth/sign-in/email')
      .send({ email: 'cuong@example.com', password: TEST_PASSWORD })
      .expect((res) => expect(res.status).toBeGreaterThanOrEqual(400));
    await cuong
      .post('/api/auth/email-otp/verify-email')
      .send({ email: 'cuong@example.com', otp: lastCode(ctx.mail) })
      .expect(200);

    const me = (await cuong.get('/api/me').expect(200)).body;
    expect(me).toMatchObject({ code: '2310003', homeClass: '23KTMT2', birthDate: '2005-05-11' });
    const classes = (await cuong.get('/api/me/classes').expect(200)).body as { id: string }[];
    expect(classes.map((item) => item.id)).toEqual([classId]);
    expect(await ctx.prisma.user.count({ where: { email: 'cuong@example.com' } })).toBe(1);
    expect((await members())[0]?.pending).toBe(false);
  });

  it('by signing in with Google for the same address', async () => {
    await importCuong();
    const cuong = await signInWithGoogle();
    const classes = (await cuong.get('/api/me/classes').expect(200)).body as { id: string }[];
    expect(classes.map((item) => item.id)).toEqual([classId]);
    expect(await ctx.prisma.user.count({ where: { email: 'cuong@example.com' } })).toBe(1);
  });

  it('even after someone else signed up with that address first', async () => {
    await importCuong();
    await browser(app)
      .post('/api/auth/sign-up/email')
      .send({ name: 'Kẻ mạo danh', email: 'cuong@example.com', password: TEST_PASSWORD })
      .expect(200);

    // The row is untouched: same name, still verified, still waiting for activation.
    const row = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'cuong@example.com' } });
    expect(row).toMatchObject({ name: 'Lê Văn Cường', emailVerified: true });
    expect((await members())[0]?.pending).toBe(true);
    await browser(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'cuong@example.com', password: TEST_PASSWORD })
      .expect((res) => expect(res.status).toBeGreaterThanOrEqual(400));

    const cuong = await signInWithGoogle();
    expect(((await cuong.get('/api/me/classes').expect(200)).body as unknown[]).length).toBe(1);
  });
});

describe('US-15 · adding a whole home class', () => {
  it('adds every learner of the home class, once', async () => {
    for (const [email, homeClass] of [
      ['a@example.com', '10A1'],
      ['b@example.com', '10A1'],
      ['c@example.com', '10A2'],
    ] as const) {
      await signUpVerified(app, ctx, { email, name: email });
      await ctx.prisma.user.update({ where: { email }, data: { homeClass } });
    }
    await ctx.prisma.user.update({
      where: { email: 'tuan@example.com' },
      data: { homeClass: '10A1' },
    });

    expect((await teacher.get('/api/home-classes').expect(200)).body).toEqual(['10A1', '10A2']);
    const res = await teacher
      .post(`/api/classes/${classId}/members/home-class`)
      .send({ homeClass: ' 10A1 ' })
      .expect(200);
    expect(res.body).toEqual({ added: 2, alreadyMembers: 0 });
    expect((await members()).map((member) => member.email).sort()).toEqual([
      'a@example.com',
      'b@example.com',
    ]);

    const again = await teacher
      .post(`/api/classes/${classId}/members/home-class`)
      .send({ homeClass: '10A1' })
      .expect(200);
    expect(again.body).toEqual({ added: 0, alreadyMembers: 2 });
  });

  it('says so when nobody is in that home class', async () => {
    const res = await teacher
      .post(`/api/classes/${classId}/members/home-class`)
      .send({ homeClass: '12C9' })
      .expect(404);
    expect(res.body.error.message).toBe('Không có người học nào thuộc lớp gốc "12C9".');
    await browser(app).get('/api/home-classes').expect(401);
  });
});

describe('US-15 · rows that point at the wrong account', () => {
  it('takes over an address someone signed up with but never confirmed', async () => {
    await browser(app)
      .post('/api/auth/sign-up/email')
      .send({ name: 'Kẻ mạo danh', email: 'cuong@example.com', password: TEST_PASSWORD })
      .expect(200);

    const res = await upload(
      teacher,
      await workbook([HEADER, ['2310003', 'Lê Văn Cường', null, 'cuong@example.com', null]]),
    ).expect(200);
    expect(res.body).toMatchObject({ added: 0, created: 1, errors: [] });

    const row = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'cuong@example.com' } });
    expect(row).toMatchObject({ name: 'Lê Văn Cường', emailVerified: true, code: '2310003' });
    expect(await ctx.prisma.account.count({ where: { userId: row.id } })).toBe(0);
    expect((await members())[0]).toMatchObject({ name: 'Lê Văn Cường', pending: true });
    // The password typed by whoever got there first opens nothing.
    await browser(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'cuong@example.com', password: TEST_PASSWORD })
      .expect((response) => expect(response.status).toBeGreaterThanOrEqual(400));
  });

  it('refuses a row found by code whose e-mail belongs to nobody on that account', async () => {
    await signUpVerified(app, ctx, { email: 'binh@example.com', name: 'Trần Bình' });
    await ctx.prisma.user.update({
      where: { email: 'binh@example.com' },
      data: { code: '2310002' },
    });

    const res = await upload(
      teacher,
      await workbook([HEADER, ['2310002', 'Trần Thị Bình', null, 'khac@example.com', null]]),
    ).expect(200);
    expect(res.body.errors).toEqual([
      { row: 2, message: 'Mã này thuộc một tài khoản có email khác với email trong file.' },
    ]);
    expect(await members()).toEqual([]);
  });
});

describe('US-15 · files built to exhaust the server', () => {
  it('refuses a small file that unpacks into far more than a class list', async () => {
    const zip = new JSZip();
    zip.file('xl/worksheets/sheet1.xml', 'A'.repeat(30 * 1024 * 1024));
    const bomb = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    expect(bomb.length).toBeLessThan(1024 * 1024);

    const res = await upload(teacher, bomb).expect(400);
    expect(res.body.error.message).toBe('File quá lớn so với một danh sách lớp.');
  });

  it('refuses a file larger than 2 MB', async () => {
    await upload(teacher, Buffer.alloc(3 * 1024 * 1024, 1)).expect(413);
  });
});
