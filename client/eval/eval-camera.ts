/**
 * `npm run eval:camera` (US-42 criterion 2): runs the camera's AI on labelled videos and prints,
 * for each condition, the false alarm rate FP/(TP+FP) and the miss rate FN/(TP+FN).
 *
 *   npm run eval:camera -- --dir eval/camera     (videos and labels.json, see eval/camera/README.md)
 *   npm run eval:camera -- --demo                (a generated grey video, to check the tool)
 *
 * The page (eval/page.ts) is served by Vite with the client's own configuration, so the models
 * and the runtime are the ones of the exam page; Chromium is driven by Playwright.
 * EVAL_BROWSER=chrome uses the installed Google Chrome, which also plays H.264 (MP4) videos.
 */
import fs from 'node:fs';
import path from 'node:path';
import { CAMERA_TYPES } from '@app/shared';
import { chromium } from '@playwright/test';
import { createServer, type Plugin } from 'vite';
import { z } from 'zod';
import {
  scoreDetections,
  type Detection,
  type LabeledVideo,
  type Score,
} from '../src/features/attempt/camera/eval-score';

/** What eval/page.ts puts on the page's window. */
interface EvalPage {
  evaluateVideo(url: string, device: string): Promise<{ type: Detection['type']; at: number }[]>;
  makeGreyVideo(seconds: number): Promise<string>;
}

const clientDir = path.resolve(import.meta.dirname, '..');
const repoRoot = path.resolve(clientDir, '..');
const args = process.argv.slice(2);
const demo = args.includes('--demo');
const dirArg = args[args.indexOf('--dir') + 1];
const dir = path.resolve(repoRoot, args.includes('--dir') && dirArg ? dirArg : 'eval/camera');

const MIME: Record<string, string> = {
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
};

/** Serves the videos of the evaluation set at `/eval-videos/`. */
function serveVideos(root: string): Plugin {
  return {
    name: 'eval-videos',
    configureServer(server) {
      server.middlewares.use('/eval-videos', (req, res, next) => {
        let name: string;
        try {
          name = decodeURIComponent((req.url ?? '').split('?')[0]!.replace(/^\//, ''));
        } catch {
          return next();
        }
        const file = path.resolve(root, name);
        if (
          !file.startsWith(root + path.sep) ||
          !fs.existsSync(file) ||
          !fs.statSync(file).isFile()
        ) {
          return next();
        }
        res.setHeader(
          'Content-Type',
          MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        );
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

const labelsSchema = z.object({
  videos: z
    .array(
      z.object({
        file: z.string().min(1, 'thiếu tên file'),
        condition: z.string().min(1, 'thiếu điều kiện'),
        device: z.enum(['may_tinh', 'dien_thoai']).optional(),
        events: z.array(
          z
            .object({
              type: z.enum(CAMERA_TYPES, { error: 'loại phải là 01, 02 hoặc 03' }),
              start: z.number().min(0, 'giây bắt đầu không được âm'),
              end: z.number(),
            })
            .refine((event) => event.end > event.start, 'giây kết thúc phải sau giây bắt đầu'),
        ),
      }),
    )
    .min(1, 'chưa có video nào'),
});

function readLabels(): LabeledVideo[] {
  const file = path.join(dir, 'labels.json');
  if (!fs.existsSync(file)) {
    throw new Error(`Không thấy ${file}. Xem eval/camera/README.md, hoặc chạy với --demo.`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`${file} không phải JSON hợp lệ.`);
  }
  const parsed = labelsSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `  ${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(`Nhãn trong ${file} chưa đúng:\n${issues.join('\n')}`);
  }
  for (const video of parsed.data.videos) {
    if (!fs.existsSync(path.join(dir, video.file))) {
      throw new Error(`Không thấy video ${video.file} trong ${dir}.`);
    }
  }
  return parsed.data.videos;
}

const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

function printTable(first: string, groups: Record<string, Score>, overall: Score): void {
  const rows = [...Object.entries(groups), ['Tất cả', overall] as const].map(
    ([condition, score]) => [
      condition,
      String(score.tp),
      String(score.fp),
      String(score.fn),
      percent(score.falseAlarmRate),
      percent(score.missRate),
    ],
  );
  const head = [first, 'Đúng (TP)', 'Báo nhầm (FP)', 'Bỏ sót (FN)', 'Báo động giả', 'Bỏ sót'];
  const widths = head.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => row[column]!.length)),
  );
  const line = (cells: string[]) =>
    cells.map((cell, column) => cell.padEnd(widths[column]!)).join('  ');
  console.log(line(head));
  console.log(widths.map((width) => '-'.repeat(width)).join('  '));
  for (const row of rows) console.log(line(row));
}

async function main(): Promise<void> {
  const server = await createServer({
    configFile: path.join(clientDir, 'vite.config.ts'),
    root: clientDir,
    logLevel: 'warn',
    server: { port: 5190, strictPort: false },
    plugins: [serveVideos(dir)],
  });
  await server.listen();
  const base = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch(
    process.env.EVAL_BROWSER ? { channel: process.env.EVAL_BROWSER } : {},
  );
  try {
    const page = await browser.newPage();
    page.on('pageerror', (error) => console.error('Lỗi trên trang:', error.message));
    await page.goto(new URL('eval/index.html', base).href);
    await page.waitForFunction(
      () => typeof (globalThis as unknown as EvalPage).evaluateVideo === 'function',
    );

    let videos: LabeledVideo[];
    const urls = new Map<string, string>();
    if (demo) {
      // No face for 6 seconds: one 01 expected, a little after 3 seconds.
      urls.set(
        'xam.webm',
        await page.evaluate(() => (globalThis as unknown as EvalPage).makeGreyVideo(6)),
      );
      videos = [
        {
          file: 'xam.webm',
          condition: 'Khung xám (thử công cụ)',
          events: [{ type: '01', start: 0, end: 6 }],
        },
      ];
    } else {
      videos = readLabels();
      for (const video of videos)
        urls.set(video.file, `/eval-videos/${encodeURIComponent(video.file)}`);
    }

    const detections: Detection[] = [];
    for (const video of videos) {
      const device = video.device ?? 'may_tinh';
      process.stdout.write(`${video.file} … `);
      const found = await page.evaluate(
        ([url, on]) => (globalThis as unknown as EvalPage).evaluateVideo(url, on),
        [urls.get(video.file)!, device] as const,
      );
      detections.push(...found.map((item) => ({ file: video.file, ...item })));
      console.log(
        found.length === 0
          ? 'không phát hiện gì'
          : found.map((f) => `${f.type}@${f.at.toFixed(1)}s`).join(', '),
      );
    }
    const { byCondition, byType, overall } = scoreDetections(videos, detections);
    console.log();
    printTable('Điều kiện', byCondition, overall);
    console.log();
    printTable('Hành vi', byType, overall);
    console.log('\nBáo động giả = FP/(TP+FP); bỏ sót = FN/(TP+FN).');
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
