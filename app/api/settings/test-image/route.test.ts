import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  generateCoverDataUrl: vi.fn(),
  loadPublishDepsConfig: vi.fn(),
}));

vi.mock('@/lib/publish/cover', () => ({
  generateCoverDataUrl: mocks.generateCoverDataUrl,
}));

vi.mock('@/lib/publish/config', () => ({
  loadPublishDepsConfig: mocks.loadPublishDepsConfig,
}));

describe('POST /api/settings/test-image', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadPublishDepsConfig.mockResolvedValue({
      imageEndpoint: 'https://saved.example/v1/images/generations',
      imageApiKey: 'saved-key',
      imageModel: 'saved-model',
      formatScriptPath: '/tmp/format.py',
      formatScriptPathSource: 'default',
    });
    mocks.generateCoverDataUrl.mockResolvedValue('data:image/png;base64,abc');
  });

  it('uses form endpoint/model/key over saved config', async () => {
    const response = await POST(
      new Request('http://localhost/api/settings/test-image', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          endpoint: 'https://apihub.agnes-ai.com/v1/images/generations',
          model: 'agnes-image-2.1-flash',
          apiKey: 'agnes-key',
          prompt: 'hello cat',
        }),
      }),
    );

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.data.ok).toBe(true);
    expect(json.data.endpoint).toBe('https://apihub.agnes-ai.com/v1/images/generations');
    expect(mocks.generateCoverDataUrl).toHaveBeenCalledWith(
      'hello cat',
      expect.objectContaining({
        config: {
          imageEndpoint: 'https://apihub.agnes-ai.com/v1/images/generations',
          imageModel: 'agnes-image-2.1-flash',
          imageApiKey: 'agnes-key',
        },
      }),
    );
  });

  it('falls back to saved key when form apiKey is empty', async () => {
    await POST(
      new Request('http://localhost/api/settings/test-image', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          endpoint: 'https://form.example/v1/images/generations',
          model: 'form-model',
          // apiKey omitted / empty → keep saved
        }),
      }),
    );

    expect(mocks.generateCoverDataUrl).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        config: {
          imageEndpoint: 'https://form.example/v1/images/generations',
          imageModel: 'form-model',
          imageApiKey: 'saved-key',
        },
      }),
    );
  });

  it('returns ok:false with message when generation fails', async () => {
    mocks.generateCoverDataUrl.mockRejectedValue(new Error('封面生成失败: HTTP 403'));
    const response = await POST(
      new Request('http://localhost/api/settings/test-image', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
    );
    const json = await response.json();
    expect(json.data.ok).toBe(false);
    expect(json.data.message).toContain('HTTP 403');
    expect(json.data.endpoint).toBe('https://saved.example/v1/images/generations');
  });
});
