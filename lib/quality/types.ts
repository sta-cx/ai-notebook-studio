export const QUALITY_REVIEW_PROMPT_VERSION = 'fact-review-v1';

export type QualityFindingStatus =
  | 'supported'
  | 'unsupported'
  | 'contradicted'
  | 'uncertain'
  | 'opinion';

export type QualityFindingSeverity = 'warning' | 'blocking';

export interface QualityFinding {
  id: string;
  claim: string;
  status: QualityFindingStatus;
  severity: QualityFindingSeverity;
  sourceIds: string[];
  evidenceQuote?: string;
  explanation: string;
  [key: string]: unknown;
}

export interface QualitySourceView {
  id: string;
  title: string;
  publisher: string;
  url: string;
  fetchStatus: 'fetched' | 'fallback' | 'failed';
  fetchedAt?: string;
  excerpt?: string;
}

export type QualityReviewState =
  | 'missing'
  | 'running'
  | 'passed'
  | 'warning'
  | 'needs_review'
  | 'approved'
  | 'failed'
  | 'stale';

export interface QualityReviewSnapshot {
  state: QualityReviewState;
  review: {
    id: number;
    article_id: number;
    content_hash: string;
    prompt_version: string;
    status: 'running' | 'completed' | 'failed';
    verdict: 'pass' | 'warning' | 'block' | null;
    summary: string | null;
    findings: QualityFinding[];
    sources: QualitySourceView[];
    model: string | null;
    error_message: string | null;
    started_at: string;
    completed_at: string | null;
  } | null;
  resolutions: Array<{
    id: number;
    review_id: number;
    finding_id: string;
    decision: 'accepted' | 'reopened';
    note: string;
    created_at: string;
  }>;
}
