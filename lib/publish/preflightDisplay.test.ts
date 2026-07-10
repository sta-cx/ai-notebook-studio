import { describe, expect, it } from 'vitest';
import type { PublishPreflightResult } from './preflight';
import {
  formatterSourceLabel,
  getFormatterPreflightContext,
} from './preflightDisplay';

const preflight: PublishPreflightResult = {
  articleId: 42,
  canPublish: false,
  checks: [
    {
      key: 'formatter',
      label: '微信排版工具',
      severity: 'blocking',
      message: '排版脚本不存在',
      context: {
        formatter: {
          required: true,
          scriptPath: '/Users/me/.ai-notebook-studio/wechat-format.py',
          source: 'default',
        },
      },
    },
  ],
  warnings: [],
  blockers: ['排版脚本不存在'],
  summary: '发布预检未通过：1 项阻断',
};

describe('preflight display helpers', () => {
  it('maps formatter script sources to concise Chinese labels', () => {
    expect(formatterSourceLabel('app_config')).toBe('Settings');
    expect(formatterSourceLabel('env')).toBe('环境变量');
    expect(formatterSourceLabel('default')).toBe('默认路径');
    expect(formatterSourceLabel('explicit')).toBe('手动传入');
  });

  it('extracts formatter context from a preflight result', () => {
    expect(getFormatterPreflightContext(preflight)).toEqual({
      required: true,
      scriptPath: '/Users/me/.ai-notebook-studio/wechat-format.py',
      source: 'default',
    });
  });

  it('returns null when formatter context is absent', () => {
    expect(
      getFormatterPreflightContext({
        ...preflight,
        checks: [{ ...preflight.checks[0], context: undefined }],
      }),
    ).toBeNull();
    expect(getFormatterPreflightContext(null)).toBeNull();
  });
});
