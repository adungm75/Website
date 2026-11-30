import type { CameraType } from '@app/shared';

/** One video of the evaluation set and the stretches a person marked in it (US-42). */
export interface LabeledVideo {
  file: string;
  /** Free text grouping the videos: lighting, glasses, camera, distance… */
  condition: string;
  /** `may_tinh` by default; a phone (`dien_thoai`) is not told a turned head (03). */
  device?: 'may_tinh' | 'dien_thoai';
  /** Seconds from the start of the video. */
  events: { type: CameraType; start: number; end: number }[];
}

export interface Detection {
  file: string;
  type: CameraType;
  /** Seconds from the start of the video. */
  at: number;
}

export interface Score {
  tp: number;
  fp: number;
  fn: number;
  /** FP / (TP + FP); null when nothing was detected. */
  falseAlarmRate: number | null;
  /** FN / (TP + FN); null when nothing was labelled. */
  missRate: number | null;
}

/** A rule fires 1 to 3 seconds into a stretch; one ending just before still counts. */
const LATE_SECONDS = 2;

const rate = (part: number, whole: number) => (whole === 0 ? null : part / whole);

function finish(counts: { tp: number; fp: number; fn: number }): Score {
  return {
    ...counts,
    falseAlarmRate: rate(counts.fp, counts.tp + counts.fp),
    missRate: rate(counts.fn, counts.tp + counts.fn),
  };
}

/**
 * Compares what the camera's AI reported with what a person labelled (US-42 criterion 2).
 * A detection inside a labelled stretch of its type (or up to 2 seconds after it) is a true
 * positive for that stretch, counted once; further detections in the same stretch are neither.
 * A detection matching no stretch is a false alarm; a stretch with none is a miss.
 */
export function scoreDetections(
  videos: LabeledVideo[],
  detections: Detection[],
): { byCondition: Record<string, Score>; byType: Record<string, Score>; overall: Score } {
  const counts = new Map<string, { tp: number; fp: number; fn: number }>();
  const types = new Map<string, { tp: number; fp: number; fn: number }>();
  const typeTally = (type: string) => {
    const tally = types.get(type) ?? { tp: 0, fp: 0, fn: 0 };
    types.set(type, tally);
    return tally;
  };
  const total = { tp: 0, fp: 0, fn: 0 };
  for (const video of videos) {
    const tally = counts.get(video.condition) ?? { tp: 0, fp: 0, fn: 0 };
    counts.set(video.condition, tally);
    const hit = new Set<number>();
    for (const detection of detections.filter((item) => item.file === video.file)) {
      const fits = (event: LabeledVideo['events'][number]) =>
        event.type === detection.type &&
        detection.at >= event.start &&
        detection.at <= event.end + LATE_SECONDS;
      // A stretch not yet counted first: one that just ended must not take the next one's hit.
      let index = video.events.findIndex((event, at) => !hit.has(at) && fits(event));
      if (index < 0) index = video.events.findIndex(fits);
      if (index < 0) {
        tally.fp += 1;
        typeTally(detection.type).fp += 1;
      } else if (!hit.has(index)) {
        hit.add(index);
        tally.tp += 1;
        typeTally(detection.type).tp += 1;
      }
    }
    tally.fn += video.events.length - hit.size;
    video.events.forEach((event, at) => {
      if (!hit.has(at)) typeTally(event.type).fn += 1;
    });
  }
  const byCondition: Record<string, Score> = {};
  for (const [condition, tally] of counts) {
    byCondition[condition] = finish(tally);
    total.tp += tally.tp;
    total.fp += tally.fp;
    total.fn += tally.fn;
  }
  const byType: Record<string, Score> = {};
  for (const [type, tally] of [...types].sort(([a], [b]) => a.localeCompare(b))) {
    byType[type] = finish(tally);
  }
  return { byCondition, byType, overall: finish(total) };
}
