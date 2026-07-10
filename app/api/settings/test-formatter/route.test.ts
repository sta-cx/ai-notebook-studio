import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkFormatterAvailable } from '@/lib/publish/format';
import { POST } from './route';

vi.mock('@/lib/publish/format', () => ({
  checkFormatterAvailable: vi.fn(),
}));

const mockCheckFormatterAvailable = vi.mocked(checkFormatterAvailable);

function request(body?: unknown): Request {
  return new Request('http://localhost/api/settings/test-formatter', {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('POST /api/settings/test-formatter', () => {
  beforeEach(() => {
    mockCheckFormatterAvailable.mockReset();
  });

  it('returns formatter availability details when the script is usable', async () => {
    mockCheckFormatterAvailable.mockResolvedValue({
      ok: true,
      scriptPath: '/Users/me/.ai-notebook-studio/wechat-format.py',
      source: 'app_config',
    });

    const response = await POST(request());
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.data).toEqual({
      ok: true,
      message: '排版器可用',
      scriptPath: '/Users/me/.ai-notebook-studio/wechat-format.py',
      source: 'app_config',
    });
  });

  it('probes an explicit script path when one is provided', async () => {
    mockCheckFormatterAvailable.mockResolvedValue({
      ok: true,
      scriptPath: '/typed/format.py',
      source: 'explicit',
    });

    await POST(request({ scriptPath: '  /typed/format.py  ' }));

    expect(mockCheckFormatterAvailable).toHaveBeenCalledWith('/typed/format.py');
  });

  it('returns ok:false when formatter probing fails', async () => {
    mockCheckFormatterAvailable.mockResolvedValue({
      ok: false,
      scriptPath: '/missing/wechat-format.py',
      source: 'default',
      reason: '排版脚本不存在',
    });

    const response = await POST(request());
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.data).toEqual({
      ok: false,
      message: '排版脚本不存在',
      scriptPath: '/missing/wechat-format.py',
      source: 'default',
    });
  });
});
