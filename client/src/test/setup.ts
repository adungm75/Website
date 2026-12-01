import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { FakeRealtime, setRealtimeFactory } from '@/lib/realtime';

// Screens are loaded on first use (React.lazy): on a busy machine the first `findBy…` of a
// page can take longer than the default second.
configure({ asyncUtilTimeout: 3000 });

// No socket in tests: pages get a client that only delivers what a test emits.
beforeEach(() => {
  setRealtimeFactory(() => new FakeRealtime());
});

afterEach(() => {
  cleanup();
});
