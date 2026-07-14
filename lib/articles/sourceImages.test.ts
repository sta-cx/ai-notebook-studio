import { describe, expect, it } from 'vitest';
import { insertLeadSourceImage, restoreDailyReportSourceImages } from './sourceImages';

describe('insertLeadSourceImage', () => {
  it('在标题后插入来源图且保持幂等', () => {
    const image = { url: 'https://example.com/news.jpg', alt: '发布会现场' };
    const first = insertLeadSourceImage('# 标题\n\n正文', image);
    const second = insertLeadSourceImage(first.content, image);

    expect(first.inserted).toBe(true);
    expect(first.content).toContain('# 标题\n\n![发布会现场](https://example.com/news.jpg)');
    expect(second).toEqual({ content: first.content, inserted: false });
  });

  it('普通 Markdown 链接不应被当成已有图片', () => {
    const markdown = [
      '# 标题',
      '',
      '[查看原图](https://example.com/news.jpg)',
      '',
      '正文。',
    ].join('\n');

    const result = insertLeadSourceImage(markdown, {
      url: 'https://example.com/news.jpg',
      alt: '来源配图',
    });

    expect(result.inserted).toBe(true);
    expect(result.content).toContain('![来源配图](https://example.com/news.jpg)');
    expect(result.content).toContain('[查看原图](https://example.com/news.jpg)');
  });

  it.each([
    ['尖括号 destination', '![已存在](<https://example.com/news.jpg>)'],
    ['带 title 的 destination', '![已存在](https://example.com/news.jpg "图片标题")'],
  ])('已有图片使用%s时不重复插入', (_label, existingImage) => {
    const markdown = `# 标题\n\n${existingImage}\n\n正文。`;

    const result = insertLeadSourceImage(markdown, {
      url: 'https://example.com/news.jpg',
      alt: '来源配图',
    });

    expect(result).toEqual({ content: markdown, inserted: false });
  });

  it('URL 含括号时使用安全的尖括号 destination', () => {
    const result = insertLeadSourceImage('# 标题\n\n正文。', {
      url: 'https://example.com/image(large).jpg',
      alt: '来源配图',
    });

    expect(result.content).toContain(
      '![来源配图](<https://example.com/image(large).jpg>)',
    );
  });
});

describe('restoreDailyReportSourceImages', () => {
  it('模型漏图时按来源链接恢复到对应新闻块', () => {
    const markdown = [
      '### 新闻 A',
      '正文。',
      '🔗 [来源](https://example.com/a)',
      '### 新闻 B',
      '正文。',
      '🔗 [来源](https://example.com/b)',
    ].join('\n\n');
    const result = restoreDailyReportSourceImages(markdown, [
      {
        url: 'https://cdn.example.com/a.jpg',
        alt: 'A 配图',
        sourceUrl: 'https://example.com/a',
        title: '新闻 A',
      },
    ]);

    expect(result.inserted).toBe(1);
    expect(result.content.indexOf('a.jpg')).toBeLessThan(result.content.indexOf('example.com/a)'));
  });

  it('找不到对应新闻时不冒险插图', () => {
    const result = restoreDailyReportSourceImages('### 另一条新闻\n正文。', [
      { url: 'https://cdn.example.com/a.jpg', alt: 'A', title: '完全不同的标题' },
    ]);
    expect(result.inserted).toBe(0);
  });

  it('来源 URL 必须精确匹配，/a 不能命中较早的 /abc', () => {
    const markdown = [
      '### 新闻 ABC',
      'ABC 正文。',
      '🔗 [来源](https://example.com/abc)',
      '### 新闻 A',
      'A 正文。',
      '🔗 [来源](https://example.com/a)',
    ].join('\n\n');

    const result = restoreDailyReportSourceImages(markdown, [
      {
        url: 'https://cdn.example.com/a.jpg',
        alt: 'A 配图',
        sourceUrl: 'https://example.com/a',
        title: '新闻 A',
      },
    ]);

    const imageIndex = result.content.indexOf('![A 配图](https://cdn.example.com/a.jpg)');
    const exactHeadingIndex = result.content.indexOf('### 新闻 A\n');
    const exactSourceIndex = result.content.lastIndexOf('[来源](https://example.com/a)');
    expect(result.inserted).toBe(1);
    expect(imageIndex).toBeGreaterThan(exactHeadingIndex);
    expect(imageIndex).toBeLessThan(exactSourceIndex);
  });

  it('标题匹配先找精确项，较早的模糊标题不能抢先', () => {
    const markdown = [
      '### OpenAI 发布 GPT-5 深度解读',
      '第一条正文。',
      '### OpenAI 发布 GPT-5',
      '第二条正文。',
    ].join('\n\n');

    const result = restoreDailyReportSourceImages(markdown, [
      {
        url: 'https://cdn.example.com/gpt-5.jpg',
        alt: 'GPT-5 配图',
        title: 'OpenAI 发布 GPT-5',
      },
    ]);

    const imageIndex = result.content.indexOf(
      '![GPT-5 配图](https://cdn.example.com/gpt-5.jpg)',
    );
    const exactHeadingIndex = result.content.indexOf('### OpenAI 发布 GPT-5\n');
    expect(result.inserted).toBe(1);
    expect(imageIndex).toBeGreaterThan(exactHeadingIndex);
  });

  it('模型把同一图片放错新闻块时会移动到来源对应块', () => {
    const imageUrl = 'https://cdn.example.com/a.jpg';
    const markdown = [
      '### 新闻 B',
      '正文 B。',
      `![错放的 A 图](${imageUrl})`,
      '🔗 [来源](https://example.com/b)',
      '### 新闻 A',
      '正文 A。',
      '🔗 [来源](https://example.com/a)',
    ].join('\n\n');

    const result = restoreDailyReportSourceImages(markdown, [
      {
        url: imageUrl,
        alt: 'A 配图',
        sourceUrl: 'https://example.com/a',
        title: '新闻 A',
      },
    ]);

    expect(result.content.match(new RegExp(imageUrl.replaceAll('.', '\\.'), 'g'))).toHaveLength(1);
    expect(result.content.indexOf(imageUrl)).toBeGreaterThan(result.content.indexOf('### 新闻 A'));
  });
});
