import { describe, expect, it } from 'vitest';
import { parseInlineMarkdown, parseMarkdownPreview, sanitizePreviewUrl } from './preview';

describe('parseMarkdownPreview', () => {
  it('parses common article markdown blocks for preview rendering', () => {
    const blocks = parseMarkdownPreview(`# AI 快讯

:::intro 今日重点 **两条** :::

## 行业风向
正文包含 [来源](https://example.com) 和 \`code\`。

> 这是一段引用。

- 第一条
- 第二条

| 名称 | 值 |
| --- | --- |
| A | **B** |

\`\`\`ts
const ok = true;
\`\`\`

:::end[关注「学习AI笔记本」]`);

    expect(blocks.map((block) => block.type)).toEqual([
      'heading',
      'callout',
      'heading',
      'paragraph',
      'blockquote',
      'list',
      'table',
      'code',
      'callout',
    ]);
    expect(blocks[0]).toMatchObject({ type: 'heading', depth: 1 });
    expect(blocks[1]).toMatchObject({ type: 'callout', kind: 'intro' });
    expect(blocks[5]).toMatchObject({ type: 'list', ordered: false });
    expect(blocks[6]).toMatchObject({ type: 'table', rows: expect.any(Array) });
    expect(blocks[7]).toMatchObject({ type: 'code', language: 'ts', value: 'const ok = true;' });
    expect(blocks[8]).toMatchObject({ type: 'callout', kind: 'end' });
  });

  it('parses multiline intro blocks', () => {
    const blocks = parseMarkdownPreview(`:::intro
第一句。
第二句。
:::

正文`);

    expect(blocks[0]).toMatchObject({ type: 'callout', kind: 'intro' });
    expect(blocks[1]).toMatchObject({ type: 'paragraph' });
  });

  it('parses fenced code info strings without stalling the preview', () => {
    const blocks = parseMarkdownPreview(`\`\`\`ts title=demo
const ok = true;
\`\`\`

正文`);

    expect(blocks).toEqual([
      { type: 'code', language: 'ts', value: 'const ok = true;' },
      { type: 'paragraph', children: [{ type: 'text', value: '正文' }] },
    ]);
  });

  it('supports longer and tilde code fences', () => {
    const blocks = parseMarkdownPreview(`\`\`\`\`js
const ticks = true;
\`\`\`\`

~~~python extra
print('ok')
~~~`);

    expect(blocks).toMatchObject([
      { type: 'code', language: 'js', value: 'const ticks = true;' },
      { type: 'code', language: 'python', value: "print('ok')" },
    ]);
  });
});

describe('parseInlineMarkdown', () => {
  it('parses emphasis, links and images without allowing unsafe urls', () => {
    const inline = parseInlineMarkdown(
      '**重点** *补充* [安全](https://example.com) [危险](javascript:alert(1)) ![图](data:image/png;base64,abc)',
    );

    expect(inline).toEqual([
      { type: 'strong', children: [{ type: 'text', value: '重点' }] },
      { type: 'text', value: ' ' },
      { type: 'emphasis', children: [{ type: 'text', value: '补充' }] },
      { type: 'text', value: ' ' },
      { type: 'link', children: [{ type: 'text', value: '安全' }], url: 'https://example.com' },
      { type: 'text', value: ' ' },
      { type: 'link', children: [{ type: 'text', value: '危险' }], url: null },
      { type: 'text', value: ' ' },
      { type: 'image', alt: '图', url: 'data:image/png;base64,abc' },
    ]);
  });
});

describe('sanitizePreviewUrl', () => {
  it('keeps supported protocols and rejects executable urls', () => {
    expect(sanitizePreviewUrl('https://example.com/a.png', 'image')).toBe('https://example.com/a.png');
    expect(sanitizePreviewUrl('/local/path', 'link')).toBe('/local/path');
    expect(sanitizePreviewUrl('mailto:hello@example.com', 'link')).toBe('mailto:hello@example.com');
    expect(sanitizePreviewUrl('javascript:alert(1)', 'link')).toBeNull();
    expect(sanitizePreviewUrl('data:text/html;base64,abc', 'image')).toBeNull();
  });
});
