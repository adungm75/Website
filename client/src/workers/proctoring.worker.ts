/// <reference lib="webworker" />
import type { FromCameraWorker, ToCameraWorker } from './camera-protocol';
import { FaceAnalyzer } from './face-analyzer';

/**
 * The camera's AI off the page's thread (US-38 criterion 2): `detectForVideo()` is synchronous
 * and would freeze the exam page. The page sends a frame only when the previous one is answered,
 * so frames never pile up here.
 */
declare const self: DedicatedWorkerGlobalScope;
let analyzer: FaceAnalyzer | null = null;

const reply = (message: FromCameraWorker) => self.postMessage(message);

self.onmessage = async (event: MessageEvent<ToCameraWorker>) => {
  const message = event.data;
  if (message.kind === 'init') {
    try {
      analyzer = await FaceAnalyzer.create(message.device, message.base, message.phoneDetection);
      reply({ kind: 'ready' });
    } catch (error) {
      reply({ kind: 'failed', reason: error instanceof Error ? error.message : String(error) });
    }
    return;
  }
  const { frame, at } = message;
  try {
    reply(
      analyzer ? { kind: 'reading', at, ...analyzer.analyze(frame, at) } : { kind: 'skipped', at },
    );
  } catch {
    // A frame that could not be read is skipped; the next one comes in a moment.
    reply({ kind: 'skipped', at });
  } finally {
    frame.close();
  }
};
