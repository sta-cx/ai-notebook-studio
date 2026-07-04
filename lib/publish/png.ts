/**
 * PNG C2PA（caBX chunk）检测与剥离
 *
 * gpt-image-2 网关返回的 PNG 含 C2PA AI 溯源元数据（caBX chunk），发布前剥离。
 * 移植自 gpt-image-2 skill 的 has_c2pa / strip_c2pa。
 * PNG 结构：8B 签名 + 若干 chunk（4B length + 4B type + data + 4B crc）。
 */

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isPng(buf: Buffer): boolean {
  return buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIGNATURE);
}

/** 检测 PNG 是否含 C2PA（caBX chunk）。非 PNG 返回 false。 */
export function hasC2pa(png: Buffer): boolean {
  if (!isPng(png)) return false;
  let idx = 8;
  while (idx + 8 <= png.length) {
    const length = png.readUInt32BE(idx);
    const type = png.subarray(idx + 4, idx + 8).toString('latin1');
    if (type === 'caBX') return true;
    idx += 8 + length + 4;
    if (type === 'IEND') break;
  }
  return false;
}

/** 剥离 caBX chunk，保留其余所有 chunk（含 IHDR/IDAT/IEND）。返回 [结果, 是否剥离]。非 PNG 原样返回。 */
export function stripC2pa(png: Buffer): [Buffer, boolean] {
  if (!isPng(png)) return [png, false];
  const parts: Buffer[] = [png.subarray(0, 8)];
  let stripped = false;
  let idx = 8;
  while (idx + 8 <= png.length) {
    const length = png.readUInt32BE(idx);
    const type = png.subarray(idx + 4, idx + 8).toString('latin1');
    const chunkEnd = idx + 8 + length + 4;
    if (type === 'caBX') {
      stripped = true;
    } else {
      parts.push(png.subarray(idx, chunkEnd));
    }
    idx = chunkEnd;
    if (type === 'IEND') break;
  }
  return [Buffer.concat(parts), stripped];
}
