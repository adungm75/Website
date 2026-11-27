import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { Prisma, PrismaClient } from '../generated/prisma/client';

export type { PrismaClient };

/**
 * The code of a database error Prisma knows, such as `P2002` (a unique index would be broken)
 * or `P2003` (a foreign key would be broken); undefined for anything else.
 */
export function prismaErrorCode(error: unknown): string | undefined {
  return error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined;
}

/** Builds the Prisma client from a `mysql://user:password@host:port/database` URL. */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  const url = new URL(databaseUrl);
  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    connectionLimit: Number(url.searchParams.get('connection_limit') ?? 10),
    // MySQL 8 signs in with caching_sha2_password; without TLS the driver has to fetch the
    // server's RSA key, which is acceptable inside the private Docker/VPS network.
    allowPublicKeyRetrieval: true,
  });
  return new PrismaClient({ adapter });
}
