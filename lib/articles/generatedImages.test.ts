import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  generateArticleCover,
  generateOptionalArticleCover,
  saveDailyReportWithImages,
} from './generatedImages';

const mocks = vi.hoisted(() => ({
  createDailyReport: vi.fn(),
  updateArticle: vi.fn(),
  generateCoverDataUrl: vi.fn(),
  loadPublishDepsConfig: vi.fn(),
}));

vi.mock('@/lib/db/articles', () => ({
  createDailyReport: mocks.createDailyReport,
  updateArticle: mocks.updateArticle,
}));

vi.mock('@/lib/publish/cover', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/publish/cover')>();
  return { ...actual, generateCoverDataUrl: mocks.generateCoverDataUrl };
});

vi.mock('@/lib/publish/config', () => ({
  loadPublishDepsConfig: mocks.loadPublishDepsConfig,
}));

const configured = {
  imageEndpoint: 'https://images.example/v1',
  imageApiKey: 'key',
  imageModel: 'image-model',
  formatScriptPath: '/tmp/format.py',
  formatScriptPathSource: 'default' as const,
};

describe('article cover generation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadPublishDepsConfig.mockResolvedValue(configured);
    mocks.generateCoverDataUrl.mockResolvedValue('data:image/png;base64,abc');
    mocks.createDailyReport.mockResolvedValue(42);
    mocks.updateArticle.mockResolvedValue({ id: 42 });
  });

  it('没有配置时自动流程静默跳过', async () => {
    mocks.loadPublishDepsConfig.mockResolvedValue({ ...configured, imageApiKey: undefined });

    await expect(
      generateOptionalArticleCover({ title: '标题', content: '正文' }),
    ).resolves.toEqual({ status: 'skipped_unconfigured' });
    expect(mocks.generateCoverDataUrl).not.toHaveBeenCalled();
  });

  it('已配置时生成封面，失败只返回状态', async () => {
    await expect(
      generateOptionalArticleCover({ title: '标题', content: '正文' }),
    ).resolves.toMatchObject({ status: 'generated', dataUrl: 'data:image/png;base64,abc' });

    mocks.generateCoverDataUrl.mockRejectedValue(new Error('gateway down'));
    await expect(
      generateOptionalArticleCover({ title: '标题', content: '正文' }),
    ).resolves.toEqual({ status: 'failed', message: 'gateway down' });
  });

  it('读取生图配置失败也只返回失败状态，不让正文生成链路抛错', async () => {
    mocks.loadPublishDepsConfig.mockRejectedValue(new Error('config unavailable'));

    await expect(
      generateOptionalArticleCover({ title: '标题', content: '正文' }),
    ).resolves.toEqual({ status: 'failed', message: 'config unavailable' });
    expect(mocks.generateCoverDataUrl).not.toHaveBeenCalled();
  });

  it('手动生成在缺配置时给出可操作错误', async () => {
    mocks.loadPublishDepsConfig.mockResolvedValue({ ...configured, imageApiKey: undefined });
    await expect(generateArticleCover({ title: '标题', content: '正文' })).rejects.toThrow(
      '未配置生图 API Key',
    );
  });

  it('日报先落正文，再保存生成封面与图片统计', async () => {
    const result = {
      title: 'AI 快讯｜2026.07.12',
      content: '# AI 快讯｜2026.07.12\n\n![来源图](https://cdn.example.com/source.jpg)',
      metadata: {
        sourceDate: '2026-07-12',
        newsCount: 1,
        sources: ['source'],
        imageStats: { sourceAttempted: 1, sourceCollected: 1, sourceInserted: 1 },
      },
    };

    await expect(saveDailyReportWithImages(result)).resolves.toBe(42);
    expect(mocks.createDailyReport).toHaveBeenCalledWith(
      expect.objectContaining({ coverSuggestion: 'https://cdn.example.com/source.jpg' }),
    );
    expect(mocks.updateArticle).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        cover_suggestion: 'data:image/png;base64,abc',
        metadata: expect.objectContaining({
          imageStats: expect.objectContaining({ coverStatus: 'generated' }),
        }),
      }),
    );
  });

  it('日报封面生成失败时仍保留已落库草稿与来源图', async () => {
    mocks.generateCoverDataUrl.mockRejectedValue(new Error('image gateway down'));
    const result = {
      title: 'AI 快讯｜2026.07.12',
      content: '# AI 快讯｜2026.07.12\n\n![来源图](https://cdn.example.com/source.jpg)',
      metadata: {
        sourceDate: '2026-07-12',
        newsCount: 1,
        sources: ['source'],
        imageStats: { sourceAttempted: 1, sourceCollected: 1, sourceInserted: 1 },
      },
    };

    await expect(saveDailyReportWithImages(result)).resolves.toBe(42);
    expect(mocks.createDailyReport).toHaveBeenCalledBefore(mocks.generateCoverDataUrl);
    expect(mocks.updateArticle).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        cover_suggestion: 'https://cdn.example.com/source.jpg',
        metadata: expect.objectContaining({
          imageStats: expect.objectContaining({
            coverStatus: 'failed',
            coverMessage: 'image gateway down',
          }),
        }),
      }),
    );
  });
});
