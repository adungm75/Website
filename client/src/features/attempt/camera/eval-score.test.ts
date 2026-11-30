import { describe, expect, it } from 'vitest';
import { scoreDetections, type LabeledVideo } from './eval-score';

const VIDEOS: LabeledVideo[] = [
  {
    file: 'sang.mp4',
    condition: 'Ánh sáng tốt',
    events: [
      { type: '01', start: 10, end: 20 },
      { type: '02', start: 40, end: 45 },
    ],
  },
  { file: 'toi.mp4', condition: 'Ánh sáng yếu', events: [{ type: '01', start: 5, end: 12 }] },
];

describe('scoreDetections (US-42 criterion 2)', () => {
  it('counts a detection inside a labelled stretch of its type as a true positive, once', () => {
    const score = scoreDetections(VIDEOS, [
      { file: 'sang.mp4', type: '01', at: 13.2 },
      // The same stretch again: neither a second hit nor a false alarm.
      { file: 'sang.mp4', type: '01', at: 19 },
      { file: 'sang.mp4', type: '02', at: 41.2 },
    ]);
    expect(score.byCondition['Ánh sáng tốt']).toEqual({
      tp: 2,
      fp: 0,
      fn: 0,
      falseAlarmRate: 0,
      missRate: 0,
    });
  });

  it('counts a detection outside any stretch, or of another type, as a false alarm', () => {
    const score = scoreDetections(VIDEOS, [
      { file: 'toi.mp4', type: '01', at: 30 },
      { file: 'toi.mp4', type: '03', at: 8 },
    ]);
    expect(score.byCondition['Ánh sáng yếu']).toEqual({
      tp: 0,
      fp: 2,
      fn: 1,
      falseAlarmRate: 1,
      missRate: 1,
    });
  });

  it('allows a detection a little after the stretch ends (the rules fire after 1 to 3 seconds)', () => {
    const score = scoreDetections(VIDEOS, [{ file: 'toi.mp4', type: '01', at: 13.5 }]);
    expect(score.byCondition['Ánh sáng yếu']!.tp).toBe(1);
    const late = scoreDetections(VIDEOS, [{ file: 'toi.mp4', type: '01', at: 15 }]);
    expect(late.byCondition['Ánh sáng yếu']!.fp).toBe(1);
  });

  it('gives FP/(TP+FP) and FN/(TP+FN) per condition and overall; null when undefined', () => {
    const score = scoreDetections(VIDEOS, [
      { file: 'sang.mp4', type: '01', at: 15 },
      { file: 'sang.mp4', type: '01', at: 30 },
    ]);
    expect(score.byCondition['Ánh sáng tốt']).toEqual({
      tp: 1,
      fp: 1,
      fn: 1,
      falseAlarmRate: 0.5,
      missRate: 0.5,
    });
    expect(score.byCondition['Ánh sáng yếu']).toEqual({
      tp: 0,
      fp: 0,
      fn: 1,
      falseAlarmRate: null,
      missRate: 1,
    });
    expect(score.overall).toMatchObject({ tp: 1, fp: 1, fn: 2 });
  });

  it('gives a hit to the next stretch when the last one is already counted', () => {
    const videos: LabeledVideo[] = [
      {
        file: 'hai.mp4',
        condition: 'Hai lần',
        events: [
          { type: '01', start: 10, end: 20 },
          { type: '01', start: 21, end: 30 },
        ],
      },
    ];
    const score = scoreDetections(videos, [
      { file: 'hai.mp4', type: '01', at: 14 },
      // Within 2 seconds after the first stretch, and inside the second.
      { file: 'hai.mp4', type: '01', at: 21.5 },
    ]);
    expect(score.byCondition['Hai lần']).toMatchObject({ tp: 2, fp: 0, fn: 0 });
  });

  it('also scores each behaviour, to read the false alarms of 01 and 03', () => {
    const score = scoreDetections(VIDEOS, [
      { file: 'sang.mp4', type: '01', at: 15 },
      { file: 'toi.mp4', type: '03', at: 3 },
    ]);
    expect(score.byType['01']).toMatchObject({ tp: 1, fp: 0, fn: 1 });
    expect(score.byType['02']).toMatchObject({ tp: 0, fp: 0, fn: 1 });
    expect(score.byType['03']).toMatchObject({ tp: 0, fp: 1, fn: 0, falseAlarmRate: 1 });
  });
});
