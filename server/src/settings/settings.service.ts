import {
  AUDIT_PAGE_SIZE,
  DEFAULT_SESSION_CONFIG,
  aiSettingsSchema,
  auditQuerySchema,
  proctoringDefaultsSchema,
  sessionConfigSchema,
  type AiProviderName,
  type AiSettingsInput,
  type AiSettingsView,
  type AuditPage,
  type AuditQuery,
  type ProctoringDefaults,
  type SessionConfig,
} from '@app/shared';
import type { AuditLog } from '../common/audit';
import type { SessionUser } from '../common/authz';
import { AppError } from '../common/errors';
import type { AuditReader, SettingsRepository } from './settings.repository';

type Actor = Pick<SessionUser, 'id' | 'role'>;

const PROCTORING_KEY = 'session_proctoring';
const AI_KEY = 'ai';

/**
 * Q3 (US-51): the system-wide defaults an administrator changes, and the audit log they read.
 * Until an administrator saves one, each setting is what the environment and section 8.4 say.
 */
export class SettingsService {
  constructor(
    private readonly repository: SettingsRepository,
    private readonly reader: AuditReader,
    private readonly audit: AuditLog,
    /** From the environment: the providers with keys, and the starting choice and limit. */
    private readonly ai: { available: AiProviderName[]; initial: AiSettingsInput },
  ) {}

  async proctoringDefaults(): Promise<ProctoringDefaults> {
    return SettingsService.proctoringOf(await this.repository.get(PROCTORING_KEY));
  }

  /** A value saved before a field existed gets that field's default of section 8.4. */
  private static proctoringOf(raw: unknown): ProctoringDefaults {
    const stored = raw === null ? null : sessionConfigSchema.shape.proctoring.safeParse(raw);
    return stored?.success ? stored.data : structuredClone(DEFAULT_SESSION_CONFIG.proctoring);
  }

  private aiOf(raw: unknown): AiSettingsView {
    const stored = aiSettingsSchema.safeParse(raw);
    const chosen = stored.success ? stored.data : this.ai.initial;
    // A provider whose key was taken out of the environment since cannot be used.
    const provider = this.ai.available.includes(chosen.provider)
      ? chosen.provider
      : this.ai.initial.provider;
    return { provider, dailyLimit: chosen.dailyLimit, available: this.ai.available };
  }

  /** What the scheduling form starts from: section 8.4 with the administrator's proctoring. */
  async sessionDefaults(): Promise<SessionConfig> {
    return {
      ...structuredClone(DEFAULT_SESSION_CONFIG),
      proctoring: await this.proctoringDefaults(),
    };
  }

  /** Sessions already made keep their own copy; only those made after see the change. */
  async updateProctoringDefaults(actor: Actor, input: unknown): Promise<ProctoringDefaults> {
    const value = proctoringDefaultsSchema.parse(input);
    await this.repository.transaction(async (db) => {
      const before = SettingsService.proctoringOf(await this.repository.get(PROCTORING_KEY, db));
      await this.repository.set(PROCTORING_KEY, value, db);
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'settings.proctoring',
          entity: 'cau_hinh_giam_sat',
          entityId: PROCTORING_KEY,
          details: { before, after: value },
        },
        db,
      );
    });
    return value;
  }

  async aiSettings(): Promise<AiSettingsView> {
    return this.aiOf(await this.repository.get(AI_KEY));
  }

  async updateAiSettings(actor: Actor, input: unknown): Promise<AiSettingsView> {
    const value = aiSettingsSchema.parse(input);
    if (!this.ai.available.includes(value.provider)) {
      throw new AppError(
        400,
        'AI_PROVIDER_UNAVAILABLE',
        'Máy chủ chưa có khóa API của nhà cung cấp này.',
      );
    }
    await this.repository.transaction(async (db) => {
      const before = this.aiOf(await this.repository.get(AI_KEY, db));
      await this.repository.set(AI_KEY, value, db);
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'settings.ai',
          entity: 'cau_hinh_giam_sat',
          entityId: AI_KEY,
          details: {
            before: { provider: before.provider, dailyLimit: before.dailyLimit },
            after: value,
          },
        },
        db,
      );
    });
    return { ...value, available: this.ai.available };
  }

  /** `GET /api/admin/audit-log`: newest first, by actor, action and time (section 8.14). */
  async auditLog(query: AuditQuery): Promise<AuditPage> {
    const { actor, action, from, to, page } = auditQuerySchema.parse(query);
    const { rows, total } = await this.reader.page(
      {
        ...(actor && { actor }),
        ...(action && { action }),
        ...(from && { from: new Date(from) }),
        ...(to && { to: new Date(to) }),
      },
      (page - 1) * AUDIT_PAGE_SIZE,
      AUDIT_PAGE_SIZE,
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        at: row.at.toISOString(),
        actor: row.actor,
        action: row.action,
        entity: row.entity,
        entityId: row.entityId,
        details: row.details,
      })),
      total,
      page,
      pageSize: AUDIT_PAGE_SIZE,
    };
  }
}
