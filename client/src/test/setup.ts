import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { FakeRealtime, setRealtimeFactory } from '@/lib/realtime';

// No socket in tests: pages get a client that only delivers what a test emits.
beforeEach(() => {
  setRealtimeFactory(() => new FakeRealtime());
});

afterEach(() => {
  cleanup();
});
