import fs from 'node:fs/promises';
import path from 'node:path';

/** Where evidence photos are kept (section 8.9: `uploads/`). Keys are `<attempt>/<violation>.jpg`. */
export interface EvidenceStore {
  save(key: string, bytes: Buffer): Promise<void>;
  /** Null when there is no such file. */
  read(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
  /** Every photo of an attempt that was deleted. */
  removeAttempt(attemptId: string): Promise<void>;
}

/** Ids come from the database (cuid); anything else in a key is refused before the disk. */
const KEY = /^[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{1,64}\.jpg$/;

const ATTEMPT_ID = /^[A-Za-z0-9_-]{1,64}$/;

function checkedAttempt(id: string): string {
  if (!ATTEMPT_ID.test(id)) throw new Error(`Invalid attempt id: ${id}`);
  return id;
}

function checked(key: string): string {
  if (!KEY.test(key)) throw new Error(`Invalid evidence key: ${key}`);
  return key;
}

/** Photos on the server's disk, under `<UPLOAD_DIR>/evidence/`. */
export class DiskEvidenceStore implements EvidenceStore {
  private readonly root: string;

  constructor(uploadDir: string) {
    this.root = path.resolve(uploadDir, 'evidence');
  }

  async save(key: string, bytes: Buffer): Promise<void> {
    const file = this.fileOf(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes);
  }

  async read(key: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(this.fileOf(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async remove(key: string): Promise<void> {
    await fs.rm(this.fileOf(key), { force: true });
  }

  async removeAttempt(attemptId: string): Promise<void> {
    const folder = path.join(this.root, checkedAttempt(attemptId));
    await fs.rm(folder, { recursive: true, force: true });
  }

  private fileOf(key: string): string {
    return path.join(this.root, ...checked(key).split('/'));
  }
}

/** Photos in memory, for tests. */
export class MemoryEvidenceStore implements EvidenceStore {
  readonly files = new Map<string, Buffer>();

  async save(key: string, bytes: Buffer): Promise<void> {
    this.files.set(checked(key), bytes);
  }

  async read(key: string): Promise<Buffer | null> {
    return this.files.get(checked(key)) ?? null;
  }

  async remove(key: string): Promise<void> {
    this.files.delete(checked(key));
  }

  async removeAttempt(attemptId: string): Promise<void> {
    const prefix = `${checkedAttempt(attemptId)}/`;
    for (const key of this.files.keys()) if (key.startsWith(prefix)) this.files.delete(key);
  }
}
