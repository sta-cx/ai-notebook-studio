import { createHash } from 'node:crypto';

export function articleContentHash(title: string, content: string | null | undefined): string {
  return createHash('sha256')
    .update(title)
    .update('\0')
    .update(content ?? '')
    .digest('hex');
}
