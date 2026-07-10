export type InlineNode =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'strong'; children: InlineNode[] }
  | { type: 'emphasis'; children: InlineNode[] }
  | { type: 'link'; children: InlineNode[]; url: string | null }
  | { type: 'image'; alt: string; url: string | null };

export type MarkdownBlock =
  | { type: 'heading'; depth: 1 | 2 | 3 | 4 | 5 | 6; children: InlineNode[] }
  | { type: 'paragraph'; children: InlineNode[] }
  | { type: 'blockquote'; children: InlineNode[] }
  | { type: 'list'; ordered: boolean; items: InlineNode[][] }
  | { type: 'code'; language: string | null; value: string }
  | { type: 'hr' }
  | { type: 'table'; header: InlineNode[][]; rows: InlineNode[][][] }
  | { type: 'callout'; kind: 'intro' | 'end'; children: InlineNode[] };

interface FenceOpening {
  marker: '`' | '~';
  length: number;
  language: string | null;
}

export function parseMarkdownPreview(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    const fence = parseFenceOpening(line);
    if (fence) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !isFenceClosing(lines[i] ?? '', fence)) {
        body.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', language: fence.language, value: body.join('\n') });
      continue;
    }

    const callout = parseCallout(lines, i);
    if (callout) {
      blocks.push(callout.block);
      i = callout.nextIndex;
      continue;
    }

    if (isTableStart(lines, i)) {
      const parsed = parseTable(lines, i);
      blocks.push(parsed.block);
      i = parsed.nextIndex;
      continue;
    }

    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+)$/);
    if (heading) {
      blocks.push({
        type: 'heading',
        depth: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        children: parseInlineMarkdown(heading[2].trim()),
      });
      i += 1;
      continue;
    }

    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    if (/^\s{0,3}>\s?/.test(line)) {
      const parts: string[] = [];
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i] ?? '')) {
        parts.push((lines[i] ?? '').replace(/^\s{0,3}>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', children: parseInlineMarkdown(parts.join(' ')) });
      continue;
    }

    const list = parseList(lines, i);
    if (list) {
      blocks.push(list.block);
      i = list.nextIndex;
      continue;
    }

    const paragraph: string[] = [];
    while (
      i < lines.length &&
      lines[i]?.trim() !== '' &&
      !isSpecialLine(lines, i)
    ) {
      paragraph.push(lines[i] ?? '');
      i += 1;
    }
    blocks.push({ type: 'paragraph', children: parseInlineMarkdown(paragraph.join(' ').trim()) });
  }

  return blocks;
}

export function parseInlineMarkdown(input: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;

  while (i < input.length) {
    const image = tryParseBracket(input, i, true);
    if (image) {
      nodes.push({ type: 'image', alt: image.label, url: sanitizePreviewUrl(image.url, 'image') });
      i = image.nextIndex;
      continue;
    }

    const link = tryParseBracket(input, i, false);
    if (link) {
      nodes.push({
        type: 'link',
        children: parseInlineMarkdown(link.label),
        url: sanitizePreviewUrl(link.url, 'link'),
      });
      i = link.nextIndex;
      continue;
    }

    if (input[i] === '`') {
      const end = input.indexOf('`', i + 1);
      if (end > i + 1) {
        nodes.push({ type: 'code', value: input.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    if (input.startsWith('**', i)) {
      const end = input.indexOf('**', i + 2);
      if (end > i + 2) {
        nodes.push({ type: 'strong', children: parseInlineMarkdown(input.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    if (input[i] === '*' && input[i + 1] !== '*') {
      const end = input.indexOf('*', i + 1);
      if (end > i + 1) {
        nodes.push({ type: 'emphasis', children: parseInlineMarkdown(input.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }

    const next = nextInlineToken(input, i + 1);
    nodes.push({ type: 'text', value: input.slice(i, next) });
    i = next;
  }

  return mergeAdjacentText(nodes);
}

export function sanitizePreviewUrl(rawUrl: string, kind: 'link' | 'image'): string | null {
  const url = rawUrl.trim().replace(/^<|>$/g, '');
  if (!url) return null;

  if (url.startsWith('/') || url.startsWith('#')) return url;
  if (/^https?:\/\//i.test(url)) return url;

  if (kind === 'link' && /^(mailto|tel):/i.test(url)) return url;
  if (kind === 'image' && /^data:image\/(png|jpeg|jpg|gif|webp);base64,/i.test(url)) {
    return url;
  }

  return null;
}

function parseCallout(
  lines: string[],
  index: number,
): { block: Extract<MarkdownBlock, { type: 'callout' }>; nextIndex: number } | null {
  const match = (lines[index] ?? '').match(/^\s*:::(intro|end)\b(.*)$/);
  if (!match) return null;

  const kind = match[1] as 'intro' | 'end';
  let content = normalizeCalloutText(match[2] ?? '');
  let nextIndex = index + 1;

  if (!content) {
    const parts: string[] = [];
    while (nextIndex < lines.length && !/^\s*:::\s*$/.test(lines[nextIndex] ?? '')) {
      parts.push(lines[nextIndex] ?? '');
      nextIndex += 1;
    }
    if (nextIndex < lines.length) nextIndex += 1;
    content = parts.join(' ').trim();
  }

  return {
    block: { type: 'callout', kind, children: parseInlineMarkdown(content) },
    nextIndex,
  };
}

function normalizeCalloutText(value: string): string {
  let text = value.trim().replace(/\s*:::\s*$/, '').trim();
  const bracketed = text.match(/^\[(.*)]$/);
  if (bracketed) text = bracketed[1].trim();
  return text;
}

function parseList(
  lines: string[],
  index: number,
): { block: Extract<MarkdownBlock, { type: 'list' }>; nextIndex: number } | null {
  const first = parseListLine(lines[index] ?? '');
  if (!first) return null;

  const items: InlineNode[][] = [];
  let i = index;
  while (i < lines.length) {
    const item = parseListLine(lines[i] ?? '');
    if (!item || item.ordered !== first.ordered) break;
    items.push(parseInlineMarkdown(item.text));
    i += 1;
  }

  return { block: { type: 'list', ordered: first.ordered, items }, nextIndex: i };
}

function parseListLine(line: string): { ordered: boolean; text: string } | null {
  const unordered = line.match(/^\s{0,3}[-*+]\s+(.+)$/);
  if (unordered) return { ordered: false, text: unordered[1].trim() };

  const ordered = line.match(/^\s{0,3}\d+[.)]\s+(.+)$/);
  if (ordered) return { ordered: true, text: ordered[1].trim() };

  return null;
}

function isTableStart(lines: string[], index: number): boolean {
  const current = lines[index] ?? '';
  const separator = lines[index + 1] ?? '';
  return current.includes('|') && isTableSeparator(separator);
}

function parseTable(
  lines: string[],
  index: number,
): { block: Extract<MarkdownBlock, { type: 'table' }>; nextIndex: number } {
  const header = splitTableRow(lines[index] ?? '').map(parseInlineMarkdown);
  let i = index + 2;
  const rows: InlineNode[][][] = [];

  while (i < lines.length && lines[i]?.trim() && lines[i]?.includes('|')) {
    rows.push(splitTableRow(lines[i] ?? '').map(parseInlineMarkdown));
    i += 1;
  }

  return { block: { type: 'table', header, rows }, nextIndex: i };
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.trim()));
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isSpecialLine(lines: string[], index: number): boolean {
  const line = lines[index] ?? '';
  return (
    parseFenceOpening(line) !== null ||
    /^\s*:::(intro|end)\b/.test(line) ||
    isTableStart(lines, index) ||
    /^\s{0,3}#{1,6}\s+/.test(line) ||
    /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line) ||
    /^\s{0,3}>\s?/.test(line) ||
    parseListLine(line) !== null
  );
}

function parseFenceOpening(line: string): FenceOpening | null {
  const match = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
  if (!match) return null;

  const fence = match[1];
  const info = match[2].trim();
  if (fence[0] === '`' && info.includes('`')) return null;

  return {
    marker: fence[0] as '`' | '~',
    length: fence.length,
    language: info.split(/\s+/, 1)[0] || null,
  };
}

function isFenceClosing(line: string, opening: FenceOpening): boolean {
  const match = line.match(/^\s{0,3}(`+|~+)\s*$/);
  return !!match && match[1][0] === opening.marker && match[1].length >= opening.length;
}

function tryParseBracket(
  input: string,
  index: number,
  image: boolean,
): { label: string; url: string; nextIndex: number } | null {
  const offset = image ? 2 : 1;
  if (image ? !input.startsWith('![', index) : input[index] !== '[') return null;

  const labelEnd = input.indexOf(']', index + offset);
  if (labelEnd === -1 || input[labelEnd + 1] !== '(') return null;

  const urlEnd = findClosingParen(input, labelEnd + 1);
  if (urlEnd === -1) return null;

  return {
    label: input.slice(index + offset, labelEnd),
    url: input.slice(labelEnd + 2, urlEnd),
    nextIndex: urlEnd + 1,
  };
}

function findClosingParen(input: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < input.length; i += 1) {
    if (input[i] === '(') {
      depth += 1;
    } else if (input[i] === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function nextInlineToken(input: string, start: number): number {
  const indexes = ['![', '[', '`', '**', '*']
    .map((token) => input.indexOf(token, start))
    .filter((value) => value >= 0);
  return indexes.length > 0 ? Math.min(...indexes) : input.length;
}

function mergeAdjacentText(nodes: InlineNode[]): InlineNode[] {
  const merged: InlineNode[] = [];
  for (const node of nodes) {
    const previous = merged[merged.length - 1];
    if (node.type === 'text' && previous?.type === 'text') {
      previous.value += node.value;
    } else if (node.type !== 'text' || node.value) {
      merged.push(node);
    }
  }
  return merged;
}
