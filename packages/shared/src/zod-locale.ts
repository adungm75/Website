import { z } from 'zod';
import { vi } from 'zod/locales';

// Validation messages travel to the Vietnamese UI inside `error.details`, so Zod's built-in
// messages are switched to Vietnamese once, for the server and the browser alike.
z.config(vi());
