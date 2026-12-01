import { scale10Of, type ReportSession, type SessionResults, type TermReport } from '@app/shared';
import type { AcademicService } from '../academic/academic.service';
import type { AttemptFigureRow } from '../attempts/attempts.repository';
import type { AttemptsService } from '../attempts/attempts.service';
import type { ClassesService } from '../classes/classes.service';
import type { SessionUser } from '../common/authz';
import type { ExamsService } from '../exams/exams.service';
import type { SessionsService } from '../exams/sessions.service';
import type { MonitorService } from '../proctoring/monitor.service';
import type { ResultsWorkbook } from './results-workbook';
import type { ReportAttempt, SessionReportBuilder } from './session-report';

type Actor = Pick<SessionUser, 'id' | 'role'>;

const isSubmitted = (status: string) => status === 'da_nop' || status === 'bi_dung';

/**
 * G9 (US-50): results of a session, its Excel file, and the report of a term or class. It owns
 * no table: attempts and violations come from their modules' services, after
 * `SessionsService.get` or `list` has checked that the actor teaches the class.
 */
export class ReportsService {
  constructor(
    private readonly sessions: SessionsService,
    private readonly classes: ClassesService,
    private readonly exams: ExamsService,
    private readonly attempts: AttemptsService,
    private readonly monitor: MonitorService,
    private readonly academic: AcademicService,
    private readonly builder: SessionReportBuilder,
    private readonly workbook: ResultsWorkbook,
  ) {}

  /** `GET /api/sessions/:id/results`: the teacher of the class or an administrator. */
  async sessionResults(actor: Actor, sessionId: string): Promise<SessionResults> {
    const session = await this.sessions.get(actor, sessionId);
    const [classroom, content, rows, violations] = await Promise.all([
      this.classes.getClass(actor, session.classroom.id),
      this.exams.contentForAttempt(session.exam.id),
      this.attempts.reportOfSession(sessionId),
      this.monitor.countedOfSession(sessionId),
    ]);
    const attempts: ReportAttempt[] = rows.map((row) => ({
      id: row.id,
      learner: row.learner,
      attemptNo: row.attemptNo,
      status: row.status,
      score: row.score,
      maxScore: row.maxScore,
      submittedAt: row.submittedAt,
      submitMethod: row.submitMethod,
      violationCount: row.violationCount,
      answers: row.answers,
      violations: violations
        .filter((violation) => violation.attemptId === row.id)
        .map(({ type, handling }) => ({ type, counted: true, handling })),
    }));
    const report = this.builder.build({
      members: classroom.members.map(({ id, name, code }) => ({ id, name, code })),
      questions: content.map(({ points, question }) => ({
        id: question.id,
        type: question.type,
        stem: String((question.content as { stem?: unknown }).stem ?? ''),
        points,
      })),
      attempts,
    });
    return {
      session: {
        id: session.id,
        title: session.title,
        classroomName: session.classroom.name,
        examTitle: session.exam.title,
        openAt: session.openAt,
        closeAt: session.closeAt,
        state: session.state,
      },
      ...report,
    };
  }

  /** `GET /api/sessions/:id/results.xlsx` */
  async resultsFile(actor: Actor, sessionId: string): Promise<{ name: string; file: Buffer }> {
    const results = await this.sessionResults(actor, sessionId);
    const school = await this.academic.getSchoolSettings();
    const name = `ket-qua-${results.session.title}-${results.session.classroomName}`
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[đĐ]/g, 'd')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase();
    return {
      name: `${name}.xlsx`,
      file: await this.workbook.build(results, {
        schoolType: school.schoolType,
        timeZone: school.timezone,
      }),
    };
  }

  /**
   * `GET /api/reports?termId=&classId=`: the sessions of the actor's classes in the term (or of
   * one class), cancelled ones left out, each with its latest attempts summed up.
   */
  async termReport(actor: Actor, termId: string, classId?: string): Promise<TermReport> {
    const [classes, all] = await Promise.all([
      this.classes.listClasses(actor, termId),
      this.sessions.list(actor, termId),
    ]);
    const memberCount = new Map(classes.map((item) => [item.id, item.memberCount]));
    const sessions = all.filter(
      (session) => session.state !== 'da_huy' && (!classId || session.classroom.id === classId),
    );
    const ids = sessions.map((session) => session.id);
    const [figures, standing] = await Promise.all([
      this.attempts.figuresOfSessions(ids),
      this.monitor.standingBySession(ids),
    ]);
    const bySession = new Map<string, AttemptFigureRow[]>();
    for (const row of figures) {
      bySession.set(row.examSessionId, [...(bySession.get(row.examSessionId) ?? []), row]);
    }

    const allLatest: AttemptFigureRow[] = [];
    const items: ReportSession[] = sessions.map((session) => {
      const latest = ReportsService.latest(bySession.get(session.id) ?? []);
      allLatest.push(...latest);
      return {
        id: session.id,
        title: session.title,
        classroom: { id: session.classroom.id, name: session.classroom.name },
        openAt: session.openAt,
        state: session.state,
        // Someone who left the class keeps their attempt, so never fewer than those who sat.
        summary: this.builder.summarize(
          latest.map(ReportsService.rowOf),
          Math.max(memberCount.get(session.classroom.id) ?? 0, latest.length),
        ),
        violations: standing.get(session.id) ?? 0,
      };
    });
    const overall = this.builder.summarize(allLatest.map(ReportsService.rowOf), 0);
    return {
      sessions: items,
      summary: {
        submitted: overall.submitted,
        average10: overall.average10,
        highest10: overall.highest10,
        lowest10: overall.lowest10,
        sessions: items.length,
        violations: items.reduce((sum, item) => sum + item.violations, 0),
      },
    };
  }

  private static latest(rows: AttemptFigureRow[]): AttemptFigureRow[] {
    const latest = new Map<string, AttemptFigureRow>();
    for (const row of rows) {
      const before = latest.get(row.learnerId);
      if (!before || row.attemptNo > before.attemptNo) latest.set(row.learnerId, row);
    }
    return [...latest.values()];
  }

  private static rowOf(row: AttemptFigureRow) {
    return {
      status: row.status,
      scale10: isSubmitted(row.status) ? scale10Of(row.score, row.maxScore) : null,
    };
  }
}
