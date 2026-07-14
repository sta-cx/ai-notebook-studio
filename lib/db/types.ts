// DB 行类型 —— 与 03-Database.sql 的表结构对应（原生 pg，无 ORM）

export interface TopicRow {
  id: number;
  title: string;
  summary: string | null;
  raw_content: string | null;
  source: string | null;
  url: string | null;
  score: number;
  recommended_columns: { columnId: number; score: number }[] | null;
  status: 'new' | 'used' | 'ignored';
  publish_time: string | null; // ISO
  image_url?: string | null;
  created_at: string;
}

export interface ColumnRow {
  id: number;
  name: string;
  description: string | null;
  audience: string | null;
  article_length: number | null;
  style_prompt: string | null;
  prompt_template: string | null;
  created_at: string;
}

export interface ArticleRow {
  id: number;
  topic_id: number | null;
  column_id: number | null;
  title: string;
  summary: string | null;
  content: string | null;
  keywords: string | null;
  cover_suggestion: string | null;
  tags: string[] | null;
  type: string | null; // 日报|深度|教程|观点|测评|周报
  status: 'draft' | 'published' | 'archived';
  is_favorite: boolean;
  article_type?: string | null;
  metadata?: Record<string, unknown> | null;
  publish_status?: 'unpublished' | 'draft' | 'published' | null;
  wechat_media_id?: string | null;
  wechat_draft_url?: string | null;
  published_at?: string | null;
  created_at: string;
  updated_at: string;
  /** PostgreSQL 行版本令牌，用于耗时操作完成后的并发安全写回。 */
  version?: string;
}

export interface RssSourceRow {
  id: number;
  name: string;
  url: string;
  enabled: boolean;
}

export interface AppConfigRow {
  key: string;
  value: string | null;
  updated_at: string; // ISO
}

export interface ArticleVariantRow {
  id: number;
  article_id: number;
  platform: string;
  title: string;
  summary: string | null;
  content: string | null;
  created_at: string; // ISO
  updated_at: string; // ISO
}

export type DailyReportRunStatus = 'running' | 'completed' | 'failed';

export type DailyReportRunProgressStep =
  | 'collecting'
  | 'deduping'
  | 'researching'
  | 'extracting-images'
  | 'writing'
  | 'optimizing'
  | 'saving';

export interface DailyReportRunRow {
  id: number;
  source_date: string;
  status: DailyReportRunStatus;
  current_step: DailyReportRunProgressStep | null;
  message: string | null;
  progress_current: number | null;
  progress_total: number | null;
  article_id: number | null;
  error_code: string | null;
  error_message: string | null;
  metadata: Record<string, unknown>;
  started_at: string;
  finished_at: string | null;
  updated_at: string;
}

export type PublishPlatform = 'wechat';
export type PublishHistoryMode = 'dry_run' | 'publish';
export type PublishHistoryStatus = 'success' | 'failed';

export interface PublishHistoryRow {
  id: number;
  article_id: number;
  platform: PublishPlatform;
  mode: PublishHistoryMode;
  status: PublishHistoryStatus;
  stage: string | null;
  media_id: string | null;
  error_message: string | null;
  duration_ms: number | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export type ArticleQualityReviewStatus = 'running' | 'completed' | 'failed';
export type ArticleQualityReviewVerdict = 'pass' | 'warning' | 'block';

export interface ArticleQualityFinding {
  id: string;
  [key: string]: unknown;
}

export interface ArticleQualitySource {
  [key: string]: unknown;
}

export interface ArticleQualityReviewRow {
  id: number;
  article_id: number;
  content_hash: string;
  prompt_version: string;
  status: ArticleQualityReviewStatus;
  verdict: ArticleQualityReviewVerdict | null;
  summary: string | null;
  findings: ArticleQualityFinding[];
  sources: ArticleQualitySource[];
  model: string | null;
  error: string | null;
  created_at: string;
  finished_at: string | null;
  updated_at: string;
}

export type ArticleQualityResolutionDecision = 'accepted' | 'reopened';

export interface ArticleQualityResolutionRow {
  id: number;
  review_id: number;
  finding_id: string;
  decision: ArticleQualityResolutionDecision;
  note: string;
  created_at: string;
}
