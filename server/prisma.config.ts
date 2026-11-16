import { config as loadDotenv } from 'dotenv';
import { defineConfig } from 'prisma/config';

// The Prisma CLI runs from server/; the .env file lives at the repository root.
loadDotenv({ path: ['.env', '../.env'], quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // The fallback matches docker-compose.yml so `prisma generate` works without any .env file.
    url: process.env.DATABASE_URL ?? 'mysql://app:app@localhost:3306/thi_trac_nghiem',
  },
});
