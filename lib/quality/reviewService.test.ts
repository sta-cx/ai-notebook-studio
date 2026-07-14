import { describe, expect, it } from 'vitest';
import type { ArticleQualityReviewRow } from '@/lib/db/types';
import { deriveQualityReviewState } from './reviewService';

const review: ArticleQualityReviewRow = {
  id: 1,
  article_id: 2,
  content_hash: 'a'.repeat(64),
  prompt_version: 'fact-review-v1',
  status: 'completed',
  verdict: 'block',
  summary: '有一项风险',
  findings: [{ id: 'F1', severity: 'blocking' }],
  sources: [],
  model: null,
  error: null,
  created_at: '2026-07-13T00:00:00Z',
  finished_at: '2026-07-13T00:00:01Z',
  updated_at: '2026-07-13T00:00:01Z',
};

describe('deriveQualityReviewState', () => {
  it('requires the latest resolution to accept every blocking finding', () => {
    expect(deriveQualityReviewState(review, [])).toBe('needs_review');
    expect(deriveQualityReviewState(review, [{
      id: 1, review_id: 1, finding_id: 'F1', decision: 'accepted', note: '已核对官方资料', created_at: '1',
    }])).toBe('approved');
    expect(deriveQualityReviewState(review, [
      { id: 1, review_id: 1, finding_id: 'F1', decision: 'accepted', note: '已核对', created_at: '1' },
      { id: 2, review_id: 1, finding_id: 'F1', decision: 'reopened', note: '需要重查', created_at: '2' },
    ])).toBe('needs_review');
  });
});
