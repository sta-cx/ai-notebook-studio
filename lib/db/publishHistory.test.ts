import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { insertPublishHistory, listPublishHistory } from './publishHistory';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('./client', () => ({
  query: mocks.query,
}));

describe('publishHistory db helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('inserts a publish history row with mode, stage, duration and metadata', async () => {
    mocks.query.mockResolvedValueOnce([]);

    await insertPublishHistory({
      article_id: 123,
      platform: 'wechat',
      mode: 'dry_run',
      status: 'failed',
      stage: 'preflight',
      duration_ms: 42,
      error_message: '缺少微信配置',
      metadata: { blockers: ['缺少微信配置'] },
    });

    expect(mocks.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO publish_history'),
      [
        123,
        'wechat',
        'dry_run',
        'failed',
        'preflight',
        null,
        '缺少微信配置',
        42,
        JSON.stringify({ blockers: ['缺少微信配置'] }),
      ],
    );
  });

  it('lists latest publish history rows and parses metadata JSON strings', async () => {
    mocks.query.mockResolvedValueOnce([
      {
        id: 9,
        article_id: 123,
        platform: 'wechat',
        mode: 'publish',
        status: 'success',
        stage: 'wechat_draft',
        media_id: 'MEDIA_ID',
        error_message: null,
        duration_ms: 1200,
        metadata: '{"imageStats":{"replaced":2,"failed":0}}',
        created_at: '2099-01-02T03:04:05.000Z',
      },
    ]);

    await expect(listPublishHistory(123, 5)).resolves.toEqual([
      {
        id: 9,
        article_id: 123,
        platform: 'wechat',
        mode: 'publish',
        status: 'success',
        stage: 'wechat_draft',
        media_id: 'MEDIA_ID',
        error_message: null,
        duration_ms: 1200,
        metadata: { imageStats: { replaced: 2, failed: 0 } },
        created_at: '2099-01-02T03:04:05.000Z',
      },
    ]);
    expect(mocks.query).toHaveBeenCalledWith(
      expect.stringContaining('ORDER BY created_at DESC, id DESC'),
      [123, 5],
    );
  });
});

describe('publishHistory schema SQL', () => {
  it('mirrors non-null metadata fields and duration constraints in init and migration SQL', () => {
    const sqlFiles = [
      '03-Database.sql',
      'scripts/migrate-publish-history-v2.sql',
    ];

    for (const sqlFile of sqlFiles) {
      const sql = readFileSync(join(process.cwd(), sqlFile), 'utf8');

      expect(sql).toContain('ALTER TABLE publish_history ALTER COLUMN mode SET NOT NULL;');
      expect(sql).toContain('ALTER TABLE publish_history ALTER COLUMN metadata SET NOT NULL;');
      expect(sql).toContain('DROP CONSTRAINT IF EXISTS publish_history_duration_ms_check');
      expect(sql).toContain('ADD CONSTRAINT publish_history_duration_ms_check');
      expect(sql).toContain('CHECK (duration_ms IS NULL OR duration_ms >= 0)');
    }
  });
});
