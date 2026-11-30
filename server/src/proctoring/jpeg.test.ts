import { describe, expect, it } from 'vitest';
import { tinyJpeg } from '../../test/jpeg-fixture';
import { readJpegSize } from './jpeg';

describe('readJpegSize (US-39 criterion 1: at most 640 px)', () => {
  it('reads the width and height of a baseline JPEG', () => {
    expect(readJpegSize(tinyJpeg(640, 480))).toEqual({ width: 640, height: 480 });
  });

  it('reads a progressive JPEG too', () => {
    expect(readJpegSize(tinyJpeg(320, 240, 0xc2))).toEqual({ width: 320, height: 240 });
  });

  it('skips the Huffman table marker, which is not a frame', () => {
    const dht = Buffer.from([0xff, 0xc4, 0x00, 0x03, 0x00]);
    const jpeg = tinyJpeg(100, 50);
    const withTable = Buffer.concat([jpeg.subarray(0, 2), dht, jpeg.subarray(2)]);
    expect(readJpegSize(withTable)).toEqual({ width: 100, height: 50 });
  });

  it('is null for anything else: PNG, text, a cut file, a scan before any frame', () => {
    expect(readJpegSize(Buffer.from('89504e470d0a1a0a', 'hex'))).toBeNull();
    expect(readJpegSize(Buffer.from('not an image'))).toBeNull();
    expect(readJpegSize(tinyJpeg(640, 480).subarray(0, 14))).toBeNull();
    expect(readJpegSize(Buffer.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02]))).toBeNull();
    expect(readJpegSize(Buffer.alloc(0))).toBeNull();
  });
});
