// Load test of US-52 criterion 2 (k6, https://k6.io):
//   100 learners sit the same session at once, autosave every 10 seconds, send browser events,
//   then submit; one teacher watches G8.
// Targets: no failed request, grading under 5 s, an alert reaches the teacher under 2 s.
//
//   npm run seed && npx tsx server/scripts/prepare-load-test.ts
//   k6 run load/exam.k6.js                      # against http://localhost:3000
//   k6 run -e BASE=https://staging.example.edu.vn load/exam.k6.js
//
// Only on a development or staging server (NODE_ENV other than production): the preparation
// script refuses production, and production limits sign-ins per address.
// The alert latency compares the server's time of the violation with the teacher's clock:
// run k6 on the server machine (or a clock in sync) for that figure to mean anything.
// NOT RUN yet: k6 is not installed on the development machine (docs/test-plan.md, section 8).
/* global __ENV, __VU */
import http from 'k6/http';
import ws from 'k6/ws';
import { check } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE = __ENV.BASE || 'http://localhost:3000';
// The page's origin: sign-in and the socket refuse any other. Locally the page is on Vite.
const ORIGIN = __ENV.ORIGIN || (__ENV.BASE ? BASE : 'http://localhost:5173');
const SESSION = __ENV.SESSION || 'tai-ca-thi';
const LEARNERS = Number(__ENV.LEARNERS || 100);
const PASSWORD = 'Demo@1234';
/** How long each learner works before submitting. */
const WORK_SECONDS = Number(__ENV.WORK_SECONDS || 120);

const submitTime = new Trend('submit_ms', true);
const alertDelay = new Trend('alert_to_teacher_ms', true);
const saveFailed = new Rate('autosave_failed');

export const options = {
  scenarios: {
    learners: {
      executor: 'per-vu-iterations',
      vus: LEARNERS,
      iterations: 1,
      maxDuration: `${WORK_SECONDS + 180}s`,
      exec: 'learner',
    },
    teacher: {
      executor: 'per-vu-iterations',
      vus: 1,
      iterations: 1,
      maxDuration: `${WORK_SECONDS + 180}s`,
      exec: 'teacher',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    autosave_failed: ['rate<0.01'],
    submit_ms: ['p(95)<5000'],
    alert_to_teacher_ms: ['p(95)<2000'],
  },
};

const json = { headers: { 'Content-Type': 'application/json', Origin: ORIGIN } };

function signIn(email) {
  const res = http.post(
    `${BASE}/api/auth/sign-in/email`,
    JSON.stringify({ email, password: PASSWORD }),
    json,
  );
  check(res, { 'signed in': (r) => r.status === 200 });
}

/** The session cookie of this VU, for the socket handshake. */
function cookieHeader() {
  const jar = http.cookieJar().cookiesForURL(BASE);
  return Object.entries(jar)
    .map(([name, values]) => `${name}=${values[0]}`)
    .join('; ');
}

/** Socket.IO over a raw websocket (Engine.IO v4): open, connect, then `onMessage(event, data)`. */
function socket(onOpen, onMessage, seconds) {
  const url = `${BASE.replace(/^http/, 'ws')}/socket.io/?EIO=4&transport=websocket`;
  return ws.connect(url, { headers: { Cookie: cookieHeader(), Origin: ORIGIN } }, (s) => {
    s.on('message', (raw) => {
      if (raw.startsWith('0'))
        s.send('40'); // Engine.IO open → Socket.IO connect
      else if (raw === '2')
        s.send('3'); // ping → pong
      else if (raw.startsWith('40')) onOpen(s);
      else if (raw.startsWith('42')) {
        const [event, data] = JSON.parse(raw.slice(2));
        onMessage(event, data);
      }
    });
    s.setTimeout(() => s.close(), seconds * 1000);
  });
}

const emit = (s, event, data, ack) => s.send(`42${ack ?? ''}${JSON.stringify([event, data])}`);

export function learner() {
  const n = String(__VU).padStart(3, '0');
  signIn(`tai${n}@demo.local`);
  const start = http.post(`${BASE}/api/sessions/${SESSION}/start`, '{}', json);
  check(start, { started: (r) => r.status === 200 || r.status === 201 });
  const attemptId = start.json('attemptId');
  const exam = http.get(`${BASE}/api/attempts/${attemptId}`, json);
  const questions = exam.json('questions') || [];

  // `ws.connect` blocks until the socket closes, so the autosave runs inside it: heartbeats,
  // one tab switch and the saves all happen at once, as on a real exam page.
  let round = 0;
  socket(
    (s) => {
      emit(s, 'attempt:heartbeat', { attemptId });
      // One tab switch per learner, a few seconds in: G8 must show it within 2 s.
      s.setTimeout(
        () => emit(s, 'proctor:event', { attemptId, type: '04', at: new Date().toISOString() }, 1),
        (3 + (__VU % 20)) * 1000,
      );
      s.setInterval(() => emit(s, 'attempt:heartbeat', { attemptId }), 10_000);
      // Every 10 s, the next few answers.
      s.setInterval(() => {
        const batch = questions.slice(round * 4, round * 4 + 4).map((q) => ({
          questionId: q.id,
          response: answerOf(q),
          savedAt: new Date().toISOString(),
        }));
        round += 1;
        if (batch.length === 0) return;
        const res = http.put(
          `${BASE}/api/attempts/${attemptId}/answers`,
          JSON.stringify({ answers: batch }),
          json,
        );
        saveFailed.add(res.status !== 200 && res.status !== 204);
      }, 10_000);
    },
    () => {},
    WORK_SECONDS,
  );

  const before = Date.now();
  // The saved answers are graded; nothing more to send.
  const submit = http.post(
    `${BASE}/api/attempts/${attemptId}/submit`,
    JSON.stringify({ method: 'nguoi_hoc' }),
    json,
  );
  submitTime.add(Date.now() - before);
  check(submit, {
    'submitted and graded': (r) => r.status === 200 && r.json('status') === 'da_nop',
  });
  // The score is there at once (grading runs inside the submit).
  const result = http.get(`${BASE}/api/attempts/${attemptId}/result`, json);
  check(result, { 'score shown': (r) => r.status === 200 });
}

/** An answer of the right shape for each kind of question (section 7.3), not always right. */
function answerOf(q) {
  if (q.type === 'mot_dap_an') return { choice: q.content.options[0].id };
  if (q.type === 'nhieu_dap_an') return { choices: [q.content.options[0].id] };
  if (q.type === 'noi_cap') return { pairs: {} };
  return q.content.mode === 'sap_xep'
    ? { order: q.content.items.map((i) => i.id) }
    : { blanks: {} };
}

export function teacher() {
  signIn('giangvien@demo.local');
  socket(
    (s) => emit(s, 'monitor:join', { sessionId: SESSION }, 1),
    (event, data) => {
      if (event === 'monitor:event' && data.kind === 'violation') {
        alertDelay.add(Date.now() - Date.parse(data.at));
      }
    },
    WORK_SECONDS + 60,
  );
}
