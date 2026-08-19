import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PUT } from './route';

const mocks = vi.hoisted(() => ({
  deleteMany: vi.fn(),
  getAllConfig: vi.fn(),
  upsertMany: vi.fn(),
  invalidateAiConfigCache: vi.fn(),
  reloadCollectionScheduler: vi.fn(),
}));

vi.mock('@/lib/db/appConfig', () => ({
  deleteMany: mocks.deleteMany,
  getAllConfig: mocks.getAllConfig,
  upsertMany: mocks.upsertMany,
}));

vi.mock('@/lib/ai', () => ({
  invalidateAiConfigCache: mocks.invalidateAiConfigCache,
}));

vi.mock('@/lib/cron/collectionScheduler', () => ({
  reloadCollectionScheduler: mocks.reloadCollectionScheduler,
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
    mocks.reloadCollectionScheduler.mockResolvedValue(undefined);
  });

  it('deletes the formatter override when format_script_path is null', async () => {
    const response = await PUT(request({ format_script_path: null }));

    expect(response.status).toBe(200);
    expect(mocks.upsertMany).toHaveBeenCalledWith({});
    expect(mocks.deleteMany).toHaveBeenCalledWith(['format_script_path']);
    expect(mocks.invalidateAiConfigCache).toHaveBeenCalledTimes(1);
    expect(mocks.reloadCollectionScheduler).not.toHaveBeenCalled();
  });

  it('updates a formatter path without deleting the override', async () => {
    const response = await PUT(request({ format_script_path: '/custom/format.py' }));

    expect(response.status).toBe(200);
    expect(mocks.upsertMany).toHaveBeenCalledWith({
      format_script_path: '/custom/format.py',
    });
    expect(mocks.deleteMany).toHaveBeenCalledWith([]);
    expect(mocks.invalidateAiConfigCache).toHaveBeenCalledTimes(1);
    expect(mocks.reloadCollectionScheduler).not.toHaveBeenCalled();
  });

  it('reloads the scheduler after saving a valid cron schedule', async () => {
    mocks.getAllConfig.mockResolvedValue({ cron_schedule: '*/30 * * * *' });

    const response = await PUT(request({ cron_schedule: '*/30 * * * *' }));

    expect(response.status).toBe(200);
    expect(mocks.upsertMany).toHaveBeenCalledWith({ cron_schedule: '*/30 * * * *' });
    expect(mocks.reloadCollectionScheduler).toHaveBeenCalledOnce();
    expect(mocks.reloadCollectionScheduler).toHaveBeenCalledWith('*/30 * * * *');
  });

  it('does not persist or reload an invalid cron schedule', async () => {
    const response = await PUT(request({ cron_schedule: 'not a cron' }));

    expect(response.status).toBe(400);
    expect(mocks.upsertMany).not.toHaveBeenCalled();
    expect(mocks.reloadCollectionScheduler).not.toHaveBeenCalled();
  });
});
