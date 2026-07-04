import { describe, expect, it, vi } from 'vitest';
import { applyRuleBasedHumanizer, humanizeChineseMarkdown } from './humanizer';
import type { AiProvider } from '@/lib/ai/provider';

describe('humanizer', () => {
  it('规则清理常见 AI 腔表达', () => {
    const result = applyRuleBasedHumanizer('这步棋走得漂亮！！\n\n\n\n这才是真正的突破。');

    expect(result).toBe('这次动作值得关注！\n\n\n这是突破。');
  });

  it('使用 AI Provider 做独立润色', async () => {
    const provider: AiProvider = {
      generateText: vi.fn().mockResolvedValue('```markdown\n# 润色后\n\n保留链接：[来源](https://example.com)\n```'),
    };

    const result = await humanizeChineseMarkdown('# 原文\n\n[来源](https://example.com)', provider);

    expect(result).toContain('# 润色后');
    expect(result).toContain('[来源](https://example.com)');
    expect(provider.generateText).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining('保留所有事实、数字、来源链接、Markdown 图片'),
        maxTokens: 4000,
      }),
    );
  });

  it('AI 润色失败时回退到规则清理结果', async () => {
    const provider: AiProvider = {
      generateText: vi.fn().mockRejectedValue(new Error('boom')),
    };

    const result = await humanizeChineseMarkdown('这才是真正的更新。', provider);

    expect(result).toBe('这是更新。');
  });
});
