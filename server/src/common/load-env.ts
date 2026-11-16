import { config } from 'dotenv';

// Import this module first in every entry point. npm runs workspace scripts from server/,
// while the single .env file sits at the repository root; values already present in the
// process environment (Docker, CI) always win over the file.
config({ path: ['.env', '../.env'], quiet: true });
