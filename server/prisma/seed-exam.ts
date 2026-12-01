/**
 * The class, question bank, exam and three sessions of section 6.3, so that a demo can start
 * at once: one session open now, one coming, one ended with results and sample violations.
 * Fixed ids: running the seed again replaces these rows and leaves everything else alone.
 */
import {
  DEFAULT_SESSION_CONFIG,
  splitQuestion,
  type QuestionDraft,
  type StoredQuestion,
  type ViolationType,
} from '@app/shared';
import { Grader } from '../src/attempts/grading/grader';
import { PermutationBuilder } from '../src/attempts/permutation';
import type { PrismaClient } from '../src/common/prisma';
import type { Prisma } from '../src/generated/prisma/client';
import { AnswerScrambler } from '../src/questions/answer-scrambler';
import { SAMPLE_QUESTIONS } from './seed-questions';

const ID = {
  classroom: 'seed-lop-cnpm-01',
  exam: 'seed-de-giua-ki',
  open: 'seed-ca-dang-mo',
  coming: 'seed-ca-sap-giao',
  ended: 'seed-ca-da-ket-thuc',
};
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** A right answer of each kind, in the shape of section 7.3. */
function rightAnswer(draft: QuestionDraft): unknown {
  switch (draft.type) {
    case 'mot_dap_an':
      return { choice: draft.correct };
    case 'nhieu_dap_an':
      return { choices: draft.correct };
    case 'noi_cap':
      return { pairs: draft.correct };
    case 'keo_tha':
      return draft.mode === 'sap_xep' ? { order: draft.correctOrder } : { blanks: draft.correct };
  }
}

/** A wrong one: the first option, or the reverse order, or nothing matched. */
function wrongAnswer(draft: QuestionDraft): unknown {
  switch (draft.type) {
    case 'mot_dap_an':
      return { choice: draft.options.find((o) => o.id !== draft.correct)!.id };
    case 'nhieu_dap_an':
      return { choices: [draft.options.at(-1)!.id] };
    case 'noi_cap':
      return { pairs: {} };
    case 'keo_tha':
      return draft.mode === 'sap_xep'
        ? { order: [...draft.correctOrder].reverse() }
        : { blanks: {} };
  }
}

export async function seedExam(
  prisma: PrismaClient,
  input: { subjectId: string; termId: string; teacherId: string; learnerIds: string[] },
  now: Date,
): Promise<void> {
  const { subjectId, termId, teacherId, learnerIds } = input;

  // Start again from nothing: sessions and their attempts, the exam, then the questions.
  const oldExam = await prisma.exam.findUnique({
    where: { id: ID.exam },
    include: { questions: true },
  });
  // Answers and violations go with their attempt (cascade).
  await prisma.attempt.deleteMany({ where: { examSession: { examId: ID.exam } } });
  await prisma.examSession.deleteMany({ where: { examId: ID.exam } });
  await prisma.exam.deleteMany({ where: { id: ID.exam } });
  if (oldExam) {
    const ids = oldExam.questions.map((q) => q.questionId);
    // A sample question a teacher has since put in another exam (or a learner answered there)
    // must stay: it is only taken out of the bank, as the editor's delete would.
    await prisma.question.deleteMany({
      where: { id: { in: ids }, examQuestions: { none: {} }, answers: { none: {} } },
    });
    await prisma.question.updateMany({ where: { id: { in: ids } }, data: { deletedAt: now } });
  }

  await prisma.classroom.upsert({
    where: { id: ID.classroom },
    create: {
      id: ID.classroom,
      termId,
      subjectId,
      teacherId,
      name: 'Công nghệ phần mềm, nhóm 01',
      joinCode: 'CNPM2601',
    },
    update: { termId, subjectId, teacherId },
  });
  for (const learnerId of learnerIds) {
    await prisma.classroomMember.upsert({
      where: { classroomId_learnerId: { classroomId: ID.classroom, learnerId } },
      create: { classroomId: ID.classroom, learnerId },
      update: {},
    });
  }

  // Through the same scrambler as the editor, so stored ids give nothing away.
  const scrambler = new AnswerScrambler();
  const drafts = SAMPLE_QUESTIONS.map((draft) => scrambler.scramble(draft));
  const questions: { id: string; stored: StoredQuestion }[] = [];
  for (const draft of drafts) {
    const stored = splitQuestion(draft);
    const row = await prisma.question.create({
      data: {
        subjectId,
        type: stored.type,
        stem: draft.stem,
        content: stored.content as Prisma.InputJsonValue,
        answerKey: stored.answerKey as Prisma.InputJsonValue,
        defaultPoints: stored.defaultPoints,
        difficulty: stored.difficulty ?? null,
        chapter: stored.chapter ?? null,
        source: 'soan_tay',
        createdById: teacherId,
        createdAt: new Date(now.getTime() - 30 * DAY),
      },
    });
    questions.push({ id: row.id, stored });
  }

  // 40 questions × 0.25 points = 10.
  const points = 0.25;
  await prisma.exam.create({
    data: {
      id: ID.exam,
      subjectId,
      title: 'Kiểm tra giữa kì · Công nghệ phần mềm',
      status: 'san_sang',
      createdById: teacherId,
      createdAt: new Date(now.getTime() - 20 * DAY),
      questions: {
        create: questions.map((question, position) => ({
          questionId: question.id,
          position,
          points,
        })),
      },
    },
  });

  const config = DEFAULT_SESSION_CONFIG as unknown as Prisma.InputJsonValue;
  const session = (id: string, title: string, openAt: Date, closeAt: Date, assignAt?: Date) =>
    prisma.examSession.create({
      data: {
        id,
        examId: ID.exam,
        classroomId: ID.classroom,
        title,
        assignAt: assignAt ?? null,
        openAt,
        closeAt,
        durationMinutes: 45,
        config,
        // Notices of the sample sessions are not sent again.
        assignNotified: true,
        openSoonNotified: true,
        createdById: teacherId,
        createdAt: new Date(now.getTime() - 10 * DAY),
      },
    });

  // Open for a week, so the demo still works on the following days.
  await session(
    ID.open,
    'Kiểm tra giữa kì (đang mở)',
    new Date(now.getTime() - 10 * MINUTE),
    new Date(now.getTime() + 7 * DAY),
  );
  await session(
    ID.coming,
    'Kiểm tra cuối chương 6',
    new Date(now.getTime() + 14 * DAY),
    new Date(now.getTime() + 14 * DAY + 60 * MINUTE),
    new Date(now.getTime() + 7 * DAY),
  );
  const endedOpen = new Date(now.getTime() - 7 * DAY);
  await session(
    ID.ended,
    'Kiểm tra giữa kì (lần thử)',
    endedOpen,
    new Date(endedOpen.getTime() + 60 * MINUTE),
  );

  // Results of the ended session: learner n gets roughly (12 − n)/12 of the questions right.
  const grader = new Grader();
  const permutations = new PermutationBuilder();
  const items = questions.map((q) => ({
    id: q.id,
    type: q.stored.type,
    content: q.stored.content,
  }));
  const violations: ViolationType[] = ['04', '05', '01'];
  for (const [n, learnerId] of learnerIds.entries()) {
    const startedAt = new Date(endedOpen.getTime() + (5 + n) * MINUTE);
    // Two learners with violations, 4 minutes apart from minute 3; the last one is stopped at
    // the fourth, so that is when the attempt ends.
    const counted = n === 2 ? 2 : n === learnerIds.length - 1 ? 4 : 0;
    const violationAt = (i: number) => new Date(startedAt.getTime() + (3 + 4 * i) * MINUTE);
    const submittedAt =
      counted >= 4 ? violationAt(3) : new Date(startedAt.getTime() + (25 + n) * MINUTE);
    const answers = questions.map((question, index) => {
      const right = (index + n) % 12 >= n;
      const response = right ? rightAnswer(drafts[index]!) : wrongAnswer(drafts[index]!);
      return {
        questionId: question.id,
        response: response as Prisma.InputJsonValue,
        savedAt: submittedAt,
        score: grader.grade(question.stored, response, points),
      };
    });
    await prisma.attempt.create({
      data: {
        examSessionId: ID.ended,
        learnerId,
        permutation: permutations.create(
          items,
          DEFAULT_SESSION_CONFIG,
        ) as unknown as Prisma.InputJsonValue,
        device: 'may_tinh',
        status: counted >= 4 ? 'bi_dung' : 'da_nop',
        startedAt,
        deadlineAt: new Date(startedAt.getTime() + 45 * MINUTE),
        submittedAt,
        submitMethod: counted >= 4 ? 'dung_bai' : n % 4 === 0 ? 'het_gio' : 'nguoi_hoc',
        score: grader.total(answers.map((a) => a.score)),
        maxScore: grader.total(questions.map(() => points)),
        violationCount: Math.min(counted, 3),
        answers: { create: answers },
        violations: {
          create: Array.from({ length: counted }, (_, i) => ({
            type: violations[i % violations.length]!,
            counted: true,
            level: i + 1,
            occurredAt: violationAt(i),
          })),
        },
      },
    });
  }
}
