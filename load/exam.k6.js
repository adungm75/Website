// US-52. Use load/run.sh in an isolated Docker network with synthetic accounts.
/* global __ENV, open */
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter, Trend } from 'k6/metrics';
import ws from 'k6/ws';

const BASE = __ENV.BASE || 'http://localhost:3000';
const ORIGIN = __ENV.ORIGIN || (__ENV.BASE ? BASE : 'http://localhost:5173');
const SESSION = 'tai-ca-thi';
const learners = Number(__ENV.LEARNERS || 100);
const work = Number(__ENV.WORK_SECONDS || 115);
const loginWindow = Number(__ENV.LOGIN_SECONDS || 20);
const photo = __ENV.PHOTO ? open(__ENV.PHOTO, 'b') : null;
const signInTime = new Trend('sign_in_ms', true);
const startTime = new Trend('start_ms', true);
const examTime = new Trend('exam_fetch_ms', true);
const saveTime = new Trend('autosave_ms', true);
const photoTime = new Trend('photo_ms', true);
const submitTime = new Trend('submit_ms', true);
const alertDelay = new Trend('alert_to_teacher_ms', true);
const graded = new Counter('graded');
const saves = new Counter('saved_answers');
const alerts = new Counter('alerts');
const photos = new Counter('photos');
const json = { headers: { 'Content-Type': 'application/json', Origin: ORIGIN } };

const scenario = {
  executor: 'per-vu-iterations',
  iterations: 1,
  maxDuration: `${loginWindow + work + 90}s`,
};
export const options = {
  scenarios: {
    teacher: { ...scenario, vus: 1, exec: 'teacher' },
    learners: { ...scenario, vus: learners, startTime: '2s', exec: 'learner' },
  },
  thresholds: {
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
    graded: [`count==${learners}`],
    saved_answers: [`count==${40 * learners}`],
    alerts: [`count==${learners}`],
    ...(photo && { photos: [`count==${learners}`] }),
    submit_ms: ['p(95)<5000'],
    alert_to_teacher_ms: ['p(95)<2000'],
    exam_fetch_ms: ['p(95)<2000'],
  },
};

function signIn(email) {
  const res = http.post(
    `${BASE}/api/auth/sign-in/email`,
    JSON.stringify({ email, password: 'Demo@1234' }),
    json,
  );
  signInTime.add(res.timings.duration);
  return check(res, { 'signed in': (r) => r.status === 200 });
}

// Socket.IO on Engine.IO v4. Carry the login cookie across the upgrade.
function socket(onOpen, onMessage, until) {
  const jar = http.cookieJar().cookiesForURL(BASE);
  const cookie = Object.entries(jar)
    .map(([name, values]) => `${name}=${values[0]}`)
    .join('; ');
  const url = `${BASE.replace(/^http/, 'ws')}/socket.io/?EIO=4&transport=websocket`;
  const res = ws.connect(url, { headers: { Cookie: cookie, Origin: ORIGIN } }, (s) => {
    s.on('message', (raw) => {
      if (raw.startsWith('0')) s.send('40');
      else if (raw === '2') s.send('3');
      else if (raw.startsWith('40')) onOpen(s);
      else if (raw.startsWith('42')) onMessage(...JSON.parse(raw.slice(2)));
    });
    s.setTimeout(() => s.close(), Math.max(1, until - Date.now()));
  });
  check(res, { 'socket upgraded': (r) => r && r.status === 101 });
}

const emit = (s, event, data) => s.send(`42${JSON.stringify([event, data])}`);

export function learner() {
  // Scenario-local indices exclude the teacher, irrespective of k6's VU allocation.
  const index = exec.scenario.iterationInTest + 1;
  if (!signIn(`tai${String(index).padStart(3, '0')}@demo.local`)) return;
  const begin = exec.scenario.startTime + loginWindow * 1000;
  sleep(Math.max(0, begin - Date.now()) / 1000);
  const start = http.post(`${BASE}/api/sessions/${SESSION}/start`, '{}', json);
  startTime.add(start.timings.duration);
  if (!check(start, { started: (r) => r.status === 201 })) return;
  const attemptId = start.json('attemptId');
  const path = `${BASE}/api/attempts/${attemptId}`;
  const exam = http.get(path, json);
  examTime.add(exam.timings.duration);
  if (
    !check(exam, { '40 questions': (r) => r.status === 200 && r.json('questions').length === 40 })
  )
    return;
  const questions = exam.json('questions');
  let round = 0;
  const batchSize = Math.ceil(40 / Math.min(10, Math.floor((work - 5) / 10)));
  socket(
    (s) => {
      const heartbeat = () => emit(s, 'attempt:heartbeat', { attemptId, cameraOn: !!photo });
      heartbeat();
      s.setInterval(heartbeat, 10000);
      s.setTimeout(
        () => emit(s, 'proctor:event', { attemptId, type: '04', at: new Date().toISOString() }),
        3000 + (index % 10) * 500,
      );
      s.setInterval(() => {
        const answers = questions.slice(round * batchSize, (round + 1) * batchSize).map((q) => ({
          questionId: q.id,
          response: answerOf(q),
          savedAt: new Date().toISOString(),
        }));
        round++;
        if (!answers.length) return;
        const res = http.put(`${path}/answers`, JSON.stringify({ answers }), json);
        saveTime.add(res.timings.duration);
        if (
          check(res, {
            'batch stored': (r) => r.status === 200 && r.json('stored') === answers.length,
          })
        )
          saves.add(answers.length);
      }, 10000);
    },
    (event, data) => {
      if (!photo || event !== 'attempt:violation' || data.attemptId !== attemptId) return;
      const res = http.post(`${path}/violations/${data.violationId}/evidence`, photo, {
        headers: { 'Content-Type': 'image/jpeg', Origin: ORIGIN },
      });
      photoTime.add(res.timings.duration);
      if (check(res, { 'photo stored': (r) => r.status === 204 })) photos.add(1);
    },
    begin + work * 1000,
  );
  const submit = http.post(`${path}/submit`, JSON.stringify({ method: 'nguoi_hoc' }), json);
  submitTime.add(submit.timings.duration);
  if (!check(submit, { submitted: (r) => r.status === 200 && r.json('status') === 'da_nop' }))
    return;
  const result = http.get(`${path}/result`, json);
  if (
    check(result, { 'score shown': (r) => r.status === 200 && typeof r.json('score') === 'number' })
  )
    graded.add(1);
}

function answerOf(q) {
  if (q.type === 'mot_dap_an') return { choice: q.content.options[0].id };
  if (q.type === 'nhieu_dap_an') return { choices: [q.content.options[0].id] };
  if (q.type === 'noi_cap') return { pairs: {} };
  return q.content.mode === 'sap_xep'
    ? { order: q.content.items.map((i) => i.id) }
    : { blanks: {} };
}

export function teacher() {
  if (!signIn('giangvien@demo.local')) return;
  const received = new Set();
  socket(
    (s) => emit(s, 'monitor:join', { sessionId: SESSION }),
    (event, data) => {
      if (event === 'monitor:event' && data.kind === 'violation' && !received.has(data.attemptId)) {
        received.add(data.attemptId);
        alerts.add(1);
        alertDelay.add(Date.now() - Date.parse(data.at));
      }
    },
    exec.scenario.startTime + (loginWindow + work + 12) * 1000,
  );
}
