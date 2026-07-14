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
        maxTokens: 6000,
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

  it('AI 改动数字、型号或证据编号时回退，保护事实锚点', async () => {
    const provider: AiProvider = {
      generateText: vi.fn().mockResolvedValue(
        '# 润色后\n\nGPT-6 得分 95%，详见 [E2]。\n\n[来源](https://example.com/report)',
      ),
    };
    const source =
      '# 原文\n\nGPT-5 得分 92.3%，详见 [E1]。\n\n[来源](https://example.com/report)';

    const result = await humanizeChineseMarkdown(source, provider);

    expect(result).toBe(source);
  });

  it('Humanizer prompt 明确禁止补写事实和改变不确定性', async () => {
    let seen = '';
    const provider: AiProvider = {
      async generateText({ prompt }) {
        seen = prompt;
        return '现有资料尚未披露价格。';
      },
    };

    await humanizeChineseMarkdown('现有资料尚未披露价格。', provider);

    expect(seen).toContain('不得新增、删除或改写任何事实性主张');
    expect(seen).toContain('不得把“可能”“尚未披露”');
  });
});
