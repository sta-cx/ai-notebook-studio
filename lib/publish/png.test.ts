import { describe, it, expect } from 'vitest';
import { hasC2pa, stripC2pa } from './png';

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** 拼一个 PNG chunk：4B length + type + data + 4B crc（剥离逻辑不校验 CRC，填 0）。 */
function chunk(type: string, data: Buffer = Buffer.alloc(0)): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
}

const png = (...chunks: Buffer[]) => Buffer.concat([SIG, ...chunks]);

describe('hasC2pa', () => {
  it('含 caBX chunk 返回 true', () => {
    const buf = png(chunk('IHDR', Buffer.alloc(13)), chunk('caBX', Buffer.from('meta')), chunk('IEND'));
    expect(hasC2pa(buf)).toBe(true);
  });

  it('不含 caBX 返回 false', () => {
    const buf = png(chunk('IHDR', Buffer.alloc(13)), chunk('IDAT', Buffer.from('xx')), chunk('IEND'));
    expect(hasC2pa(buf)).toBe(false);
  });

  it('非 PNG 返回 false', () => {
    expect(hasC2pa(Buffer.from('not a png'))).toBe(false);
  });
});

describe('stripC2pa', () => {
  it('剥离 caBX，保留其余 chunk 与顺序（含 IEND）', () => {
    const ihdr = chunk('IHDR', Buffer.alloc(13));
    const idat = chunk('IDAT', Buffer.from('imagedata'));
    const iend = chunk('IEND');
    const buf = png(ihdr, chunk('caBX', Buffer.from('c2pa-meta')), idat, iend);

    const [out, stripped] = stripC2pa(buf);
    expect(stripped).toBe(true);
    expect(out.equals(png(ihdr, idat, iend))).toBe(true);
    expect(hasC2pa(out)).toBe(false);
  });

  it('无 caBX 时内容不变且 stripped=false', () => {
    const buf = png(chunk('IHDR', Buffer.alloc(13)), chunk('IEND'));
    const [out, stripped] = stripC2pa(buf);
    expect(stripped).toBe(false);
    expect(out.equals(buf)).toBe(true);
  });

  it('非 PNG 原样返回（同一引用）', () => {
    const raw = Buffer.from('jpeg-or-whatever');
    const [out, stripped] = stripC2pa(raw);
    expect(stripped).toBe(false);
    expect(out).toBe(raw);
  });
});
