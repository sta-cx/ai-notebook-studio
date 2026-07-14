import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addArticleQualityResolution,
  completeArticleQualityReview,
  createArticleQualityReview,
  failArticleQualityReview,
  getLatestArticleQualityReview,
  getLatestValidArticleQualityReview,
  listArticleQualityResolutions,
} from './articleQualityReviews';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('./client', () => ({
  query: mocks.query,
}));

function reviewRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 41,
    article_id: 7,
    content_hash: 'a'.repeat(64),
    prompt_version: 'quality-v1',
    status: 'running',
    verdict: null,
    summary: null,
    findings: [],
    sources: [],
    model: 'claude-sonnet-4-5',
    error: null,
    created_at: '2099-01-02T03:04:05.000Z',
    finished_at: null,
    updated_at: '2099-01-02T03:04:05.000Z',
    ...overrides,
  };
}

describe('articleQualityReviews db helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates a running review with its cache identity and model', async () => {
    mocks.query.mockResolvedValueOnce([reviewRow()]);

    const result = await createArticleQualityReview({
      articleId: 7,
      contentHash: 'a'.repeat(64),
      promptVersion: 'quality-v1',
      model: 'claude-sonnet-4-5',
    });

    expect(result.status).toBe('running');
    expect(mocks.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO article_quality_review'),
      [7, 'a'.repeat(64), 'quality-v1', 'claude-sonnet-4-5'],
    );
  });

  it('completes only a running review and serializes structured evidence', async () => {
    const findings = [
      { id: 'unsupported-claim-1', message: '性能数字没有可核验来源' },
    ];
    const sources = [{ url: 'https://example.com/source', title: 'Source' }];
    mocks.query.mockResolvedValueOnce([
      reviewRow({
        status: 'completed',
        verdict: 'block',
        summary: '发现一项无来源事实',
        findings: JSON.stringify(findings),
        sources: JSON.stringify(sources),
        finished_at: '2099-01-02T03:05:05.000Z',
      }),
    ]);

    const result = await completeArticleQualityReview(41, {
      verdict: 'block',
      summary: '发现一项无来源事实',
      findings,
      sources,
    });

    expect(result?.findings).toEqual(findings);
    expect(result?.sources).toEqual(sources);
    expect(mocks.query).toHaveBeenCalledWith(
      expect.stringMatching(/UPDATE article_quality_review[\s\S]*WHERE id = \$1 AND status = 'running'/),
      [
        41,
        'block',
        '发现一项无来源事实',
        JSON.stringify(findings),
        JSON.stringify(sources),
        null,
      ],
    );
  });

  it('fails only a running review and preserves an optional model name', async () => {
    mocks.query.mockResolvedValueOnce([
      reviewRow({
        status: 'failed',
        error: '模型响应无法解析',
        finished_at: '2099-01-02T03:05:05.000Z',
      }),
    ]);

    const result = await failArticleQualityReview(41, {
      error: '模型响应无法解析',
      model: 'claude-sonnet-4-5',
    });

    expect(result?.status).toBe('failed');
    expect(result?.error).toBe('模型响应无法解析');
    expect(mocks.query).toHaveBeenCalledWith(
      expect.stringMatching(/UPDATE article_quality_review[\s\S]*WHERE id = \$1 AND status = 'running'/),
      [41, '模型响应无法解析', 'claude-sonnet-4-5'],
    );
  });

  it('returns null when a terminal review cannot be updated again', async () => {
    mocks.query.mockResolvedValueOnce([]);

    await expect(
      failArticleQualityReview(41, { error: '迟到的失败回写' }),
    ).resolves.toBeNull();
  });

  it('gets the latest review for an article', async () => {
    mocks.query.mockResolvedValueOnce([reviewRow()]);

    await expect(getLatestArticleQualityReview(7)).resolves.toMatchObject({
      id: 41,
      article_id: 7,
    });
    expect(mocks.query).toHaveBeenCalledWith(
      expect.stringMatching(/WHERE article_id = \$1[\s\S]*ORDER BY created_at DESC, id DESC/),
      [7],
    );
  });

  it('reuses only a completed review for the same article, hash, and prompt version', async () => {
    mocks.query.mockResolvedValueOnce([
      reviewRow({ status: 'completed', verdict: 'pass', summary: '通过' }),
    ]);

    const result = await getLatestValidArticleQualityReview(
      7,
      'a'.repeat(64),
      'quality-v1',
    );

    expect(result?.verdict).toBe('pass');
    expect(mocks.query).toHaveBeenCalledWith(
      expect.stringMatching(
        /article_id = \$1[\s\S]*content_hash = \$2[\s\S]*prompt_version = \$3[\s\S]*status = 'completed'[\s\S]*verdict IS NOT NULL/,
      ),
      [7, 'a'.repeat(64), 'quality-v1'],
    );
  });

  it('appends and lists manual finding resolutions chronologically', async () => {
    const resolution = {
      id: 12,
      review_id: 41,
      finding_id: 'unsupported-claim-1',
      decision: 'accepted' as const,
      note: '已核对官网公告，决定保留并补充链接',
      created_at: '2099-01-02T04:00:00.000Z',
    };
    mocks.query.mockResolvedValueOnce([resolution]).mockResolvedValueOnce([resolution]);

    await expect(
      addArticleQualityResolution({
        reviewId: 41,
        findingId: 'unsupported-claim-1',
        decision: 'accepted',
        note: '已核对官网公告，决定保留并补充链接',
      }),
    ).resolves.toEqual(resolution);
    expect(mocks.query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('INSERT INTO article_quality_resolution'),
      [
        41,
        'unsupported-claim-1',
        'accepted',
        '已核对官网公告，决定保留并补充链接',
      ],
    );

    await expect(listArticleQualityResolutions(41)).resolves.toEqual([resolution]);
    expect(mocks.query).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/WHERE review_id = \$1[\s\S]*ORDER BY created_at, id/),
      [41],
    );
  });
});

describe('article quality review schema SQL', () => {
  it('keeps the primary DDL and idempotent migration aligned', () => {
    for (const sqlFile of [
      '03-Database.sql',
      'scripts/migrate-article-quality-review.sql',
    ]) {
      const sql = readFileSync(join(process.cwd(), sqlFile), 'utf8');

      expect(sql).toContain('CREATE TABLE IF NOT EXISTS article_quality_review');
      expect(sql).toContain("CHECK (status IN ('running', 'completed', 'failed'))");
      expect(sql).toContain("verdict IN ('pass', 'warning', 'block')");
      expect(sql).toContain("findings JSONB NOT NULL DEFAULT '[]'::jsonb");
      expect(sql).toContain("sources JSONB NOT NULL DEFAULT '[]'::jsonb");
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS article_quality_resolution');
      expect(sql).toContain("CHECK (decision IN ('accepted', 'reopened'))");
      expect(sql).toContain('note TEXT NOT NULL');
      expect(sql).toContain("WHERE status = 'completed' AND verdict IS NOT NULL");
    }
  });

  it('runs the quality-review migration during database initialization', () => {
    const dbInit = readFileSync(join(process.cwd(), 'scripts/db-init.sh'), 'utf8');
    expect(dbInit).toContain(
      '< scripts/migrate-article-quality-review.sql',
    );
  });
});
