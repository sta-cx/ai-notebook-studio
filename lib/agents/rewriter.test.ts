import { describe, it, expect } from 'vitest';
import { rewriteArticle, parseRewrite, SUPPORTED_PLATFORMS } from './rewriter';
import { type AiProvider, AiProviderError } from '@/lib/ai';

const source = { title: '源标题', content: '源正文内容', summary: '源摘要' };

describe('SUPPORTED_PLATFORMS', () => {
  it('includes wechat', () => {
    expect(SUPPORTED_PLATFORMS).toContain('wechat');
  });
});

describe('parseRewrite', () => {
  it('parses JSON {title,summary,content} even with surrounding text', () => {
    const raw = '前言 {"title":"新标题","summary":"新摘要","content":"# 新正文"} 后缀';
    expect(parseRewrite(raw, 'FB')).toEqual({
      title: '新标题',
      summary: '新摘要',
      content: '# 新正文',
    });
  });

  it('falls back to raw content + source title + empty summary when not JSON', () => {
    const raw = '# 这是一段 markdown\n无 JSON';
    expect(parseRewrite(raw, '源标题')).toEqual({
      title: '源标题',
      content: raw,
      summary: '',
    });
  });
});

describe('rewriteArticle', () => {
  it('assembles source into prompt and returns parsed rewrite', async () => {
    let seen = '';
    const spy: AiProvider = {
      async generateText({ prompt }) {
        seen = prompt;
        return '{"title":"公众号版","summary":"摘要","content":"# 正文"}';
      },
    };
    const r = await rewriteArticle({ source, platform: 'wechat' }, spy);
    expect(r.title).toBe('公众号版');
    expect(r.content).toBe('# 正文');
    expect(r.summary).toBe('摘要');
    expect(seen).toContain('源标题');
    expect(seen).toContain('源正文内容');
    expect(seen).toContain('源摘要');
  });

  it('rejects unsupported platform', async () => {
    const spy: AiProvider = { async generateText() { return '{}'; } };
    await expect(rewriteArticle({ source, platform: 'xhs' }, spy)).rejects.toThrow();
  });

  it('falls back to source title + raw content when AI returns non-JSON text', async () => {
    const spy: AiProvider = {
      async generateText() {
        return '这是一段没有花括号的纯文本输出，extractJson 返回 null。';
      },
    };
    const r = await rewriteArticle({ source, platform: 'wechat' }, spy);
    expect(r.title).toBe(source.title);
    expect(r.content).toBe('这是一段没有花括号的纯文本输出，extractJson 返回 null。');
    expect(r.summary).toBe('');
  });

  it('bubbles AiProviderError after retry', async () => {
    let calls = 0;
    const throwing: AiProvider = {
      async generateText() {
        calls++;
        throw new AiProviderError('boom');
      },
    };
    await expect(rewriteArticle({ source, platform: 'wechat' }, throwing)).rejects.toBeInstanceOf(
      AiProviderError,
    );
    expect(calls).toBeGreaterThan(1);
  });
});
