import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PUT } from './route';

const mocks = vi.hoisted(() => ({
  deleteMany: vi.fn(),
  getAllConfig: vi.fn(),
  upsertMany: vi.fn(),
  invalidateAiConfigCache: vi.fn(),
}));

vi.mock('@/lib/db/appConfig', () => ({
  deleteMany: mocks.deleteMany,
  getAllConfig: mocks.getAllConfig,
  upsertMany: mocks.upsertMany,
}));

vi.mock('@/lib/ai', () => ({
  invalidateAiConfigCache: mocks.invalidateAiConfigCache,
}));

function request(body: unknown): Request {
  return new Request('http://localhost/api/settings', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

describe('PUT /api/settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAllConfig.mockResolvedValue({});
    mocks.upsertMany.mockResolvedValue(undefined);
    mocks.deleteMany.mockResolvedValue(undefined);
  });

  it('deletes the formatter override when format_script_path is null', async () => {
    const response = await PUT(request({ format_script_path: null }));

    expect(response.status).toBe(200);
    expect(mocks.upsertMany).toHaveBeenCalledWith({});
    expect(mocks.deleteMany).toHaveBeenCalledWith(['format_script_path']);
    expect(mocks.invalidateAiConfigCache).toHaveBeenCalledTimes(1);
  });

  it('updates a formatter path without deleting the override', async () => {
    const response = await PUT(request({ format_script_path: '/custom/format.py' }));

    expect(response.status).toBe(200);
    expect(mocks.upsertMany).toHaveBeenCalledWith({
      format_script_path: '/custom/format.py',
    });
    expect(mocks.deleteMany).toHaveBeenCalledWith([]);
    expect(mocks.invalidateAiConfigCache).toHaveBeenCalledTimes(1);
  });
});
