import type { AiProvider } from '@/lib/ai';
import { getPool } from '@/lib/db/client';
import { getArticle } from '@/lib/db/articles';
import { getTopic } from '@/lib/db/topics';
import {
  addArticleQualityResolution,
  completeArticleQualityReview,
  createArticleQualityReview,
  failArticleQualityReview,
  getLatestArticleQualityReview,
  getLatestValidArticleQualityReview,
  isArticleQualityReviewStale,
  listArticleQualityResolutions,
} from '@/lib/db/articleQualityReviews';
import type {
  ArticleQualityResolutionRow,
  ArticleQualityReviewRow,
  ArticleRow,
} from '@/lib/db/types';
import {
  buildTopicEvidencePack,
  type EvidencePack,
  type EvidenceSource,
} from '@/lib/agents/evidence';
import { checkArticleFacts } from '@/lib/agents/factChecker';
import {
  suggestFactFix,
  type FactFixMode,
  type FactFixSuggestion,
} from '@/lib/agents/factFixer';
import { fetchArticleContent } from '@/lib/utils/web-scraper';
import { articleContentHash } from './hash';
import {
  QUALITY_REVIEW_PROMPT_VERSION,
  type QualityFinding,
  type QualityReviewSnapshot,
  type QualityReviewState,
  type QualitySourceView,
} from './types';

const QUALITY_REVIEW_LOCK_NAMESPACE = BigInt(20_260_713);
const ADVISORY_LOCK_KEYSPACE = BigInt(4_294_967_296);
const MAX_ARTICLE_LINK_SOURCES = 10;
const RUNNING_REVIEW_TIMEOUT_MS = 15 * 60 * 1_000;

export class QualityReviewInProgressError extends Error {
  constructor() {
    super('该文章正在进行事实审校，请稍后再试');
    this.name = 'QualityReviewInProgressError';
  }
}

export async function collectArticleEvidence(article: ArticleRow): Promise<EvidencePack> {
  const sources: EvidenceSource[] = [];
  const warnings: string[] = [];
  const seenUrls = new Set<string>();

  if (article.topic_id) {
    const topic = await getTopic(article.topic_id);
    if (topic) {
      const topicPack = await buildTopicEvidencePack(topic, { maxContentChars: 10_000 });
      for (const source of topicPack.sources) {
        sources.push({ ...source, id: `S${sources.length + 1}` });
        if (source.url) seenUrls.add(normalizeUrl(source.url));
      }
      warnings.push(...topicPack.warnings);
    }
  }

  const links = extractMarkdownLinks(article.content ?? '')
    .filter((link) => !seenUrls.has(normalizeUrl(link.url)))
    .slice(0, MAX_ARTICLE_LINK_SOURCES);
  const linkedSources = await Promise.all(links.map(async (link, index) => {
    const content = (await fetchArticleContent(link.url, { maxChars: 8_000 }))?.trim() ?? '';
    return {
      id: `S${sources.length + index + 1}`,
      title: link.label,
      publisher: publisherFromLink(link.label, link.url),
      url: link.url,
      content,
      fetchStatus: content ? 'fetched' as const : 'failed' as const,
      ...(content ? { fetchedAt: new Date().toISOString() } : {}),
    };
  }));
  sources.push(...linkedSources);
  for (const source of linkedSources) {
    if (source.fetchStatus === 'failed') warnings.push(`来源无法访问：${source.url}`);
  }

  const usableChars = sources.reduce((sum, source) => sum + source.content.trim().length, 0);
  if (sources.length === 0) warnings.push('文章没有关联热点或可识别的 Markdown 来源链接。');
  return {
    sources,
    status: usableChars >= 120 ? 'ready' : 'insufficient',
    warnings,
  };
}

export async function runArticleQualityReview(
  articleId: number,
  provider: AiProvider,
  options: { evidence?: EvidencePack } = {},
): Promise<QualityReviewSnapshot> {
  return withArticleQualityLock(articleId, async () => {
    const article = await getArticle(articleId);
    if (!article) throw new Error('文章不存在');
    const hash = articleContentHash(article.title, article.content);
    const review = await createArticleQualityReview({
      articleId,
      contentHash: hash,
      promptVersion: QUALITY_REVIEW_PROMPT_VERSION,
      model: 'configured-provider',
    });

    try {
      const evidence = options.evidence ?? await collectArticleEvidence(article);
      const result = await checkArticleFacts(article, evidence, provider);
      await completeArticleQualityReview(review.id, {
        verdict: result.verdict,
        summary: result.summary,
        findings: result.findings,
        sources: evidence.sources,
        model: 'configured-provider',
      });
    } catch (error) {
      await failArticleQualityReview(review.id, {
        error: error instanceof Error ? error.message : String(error),
        model: 'configured-provider',
      });
      throw error;
    }

    const latestArticle = await getArticle(articleId);
    if (!latestArticle) throw new Error('文章不存在');
    return getArticleQualitySnapshot(latestArticle);
  });
}

export async function getArticleQualitySnapshot(
  article: ArticleRow,
): Promise<QualityReviewSnapshot> {
  const hash = articleContentHash(article.title, article.content);
  const latest = await getLatestArticleQualityReview(article.id);

  if (
    latest?.content_hash === hash &&
    latest.prompt_version === QUALITY_REVIEW_PROMPT_VERSION &&
    latest.status === 'running'
  ) {
    if (await isArticleQualityReviewStale(latest.id, RUNNING_REVIEW_TIMEOUT_MS)) {
      return toSnapshot('failed', { ...latest, error: '事实审校任务已超时，请重新运行' }, []);
    }
    return toSnapshot('running', latest, []);
  }

  const valid = await getLatestValidArticleQualityReview(
    article.id,
    hash,
    QUALITY_REVIEW_PROMPT_VERSION,
  );
  if (valid) {
    const resolutions = await listArticleQualityResolutions(valid.id);
    return toSnapshot(deriveQualityReviewState(valid, resolutions), valid, resolutions);
  }

  if (
    latest?.content_hash === hash &&
    latest.prompt_version === QUALITY_REVIEW_PROMPT_VERSION &&
    latest.status === 'failed'
  ) {
    return toSnapshot('failed', latest, []);
  }
  return toSnapshot(latest ? 'stale' : 'missing', latest, []);
}

export function deriveQualityReviewState(
  review: ArticleQualityReviewRow,
  resolutions: ArticleQualityResolutionRow[],
): QualityReviewState {
  if (review.status === 'running') return 'running';
  if (review.status === 'failed') return 'failed';
  const findings = review.findings as QualityFinding[];
  const blocking = findings.filter((finding) => finding.severity === 'blocking');
  if (blocking.length > 0) {
    const latestResolution = latestResolutionByFinding(resolutions);
    const unresolved = blocking.some(
      (finding) => latestResolution.get(finding.id)?.decision !== 'accepted',
    );
    return unresolved ? 'needs_review' : 'approved';
  }
  return review.verdict === 'warning' ? 'warning' : 'passed';
}

export async function suggestArticleFactFix(input: {
  article: ArticleRow;
  reviewId: number;
  findingId: string;
  mode: FactFixMode;
  expectedContentHash: string;
  provider: AiProvider;
}): Promise<FactFixSuggestion> {
  const currentHash = articleContentHash(input.article.title, input.article.content);
  if (currentHash !== input.expectedContentHash) throw new Error('文章内容已变化，请重新审校');
  const review = await getLatestValidArticleQualityReview(
    input.article.id,
    currentHash,
    QUALITY_REVIEW_PROMPT_VERSION,
  );
  if (!review || review.id !== input.reviewId) throw new Error('审校报告已过期，请重新审校');
  const finding = (review.findings as QualityFinding[]).find((item) => item.id === input.findingId);
  if (!finding) throw new Error('审校问题不存在');

  const allSources = review.sources as EvidenceSource[];
  const sourceIds = new Set(finding.sourceIds);
  // 优先给这条 finding 引用的来源；correct 尤其依赖它们。无引用则回退全部来源做背景。
  const scoped = allSources.filter((source) => sourceIds.has(source.id));
  const sources = scoped.length > 0 ? scoped : allSources;

  return suggestFactFix(
    { title: input.article.title, content: input.article.content ?? '' },
    finding,
    input.mode,
    sources,
    input.provider,
  );
}

export async function resolveArticleQualityFinding(input: {
  article: ArticleRow;
  reviewId: number;
  findingId: string;
  accepted: boolean;
  note: string;
  expectedContentHash: string;
}): Promise<QualityReviewSnapshot> {
  const currentHash = articleContentHash(input.article.title, input.article.content);
  if (currentHash !== input.expectedContentHash) throw new Error('文章内容已变化，请重新审校');
  const review = await getLatestValidArticleQualityReview(
    input.article.id,
    currentHash,
    QUALITY_REVIEW_PROMPT_VERSION,
  );
  if (!review || review.id !== input.reviewId) throw new Error('审校报告已过期，请重新审校');
  const finding = (review.findings as QualityFinding[]).find((item) => item.id === input.findingId);
  if (!finding || finding.severity !== 'blocking') throw new Error('审校问题不存在或无需人工放行');

  await addArticleQualityResolution({
    reviewId: review.id,
    findingId: finding.id,
    decision: input.accepted ? 'accepted' : 'reopened',
    note: input.note.trim(),
  });
  return getArticleQualitySnapshot(input.article);
}

function toSnapshot(
  state: QualityReviewState,
  review: ArticleQualityReviewRow | null,
  resolutions: ArticleQualityResolutionRow[],
): QualityReviewSnapshot {
  return {
    state,
    review: review ? {
      id: review.id,
      article_id: review.article_id,
      content_hash: review.content_hash,
      prompt_version: review.prompt_version,
      status: review.status,
      verdict: review.verdict,
      summary: review.summary,
      findings: review.findings as QualityFinding[],
      sources: (review.sources as EvidenceSource[]).map(toSourceView),
      model: review.model,
      error_message: review.error,
      started_at: review.created_at,
      completed_at: review.finished_at,
    } : null,
    resolutions,
  };
}

function toSourceView(source: EvidenceSource): QualitySourceView {
  return {
    id: source.id,
    title: source.title,
    publisher: source.publisher,
    url: source.url,
    fetchStatus: source.fetchStatus,
    ...(source.fetchedAt ? { fetchedAt: source.fetchedAt } : {}),
    ...(source.content ? { excerpt: source.content.replace(/\s+/g, ' ').slice(0, 240) } : {}),
  };
}

function latestResolutionByFinding(resolutions: ArticleQualityResolutionRow[]) {
  const result = new Map<string, ArticleQualityResolutionRow>();
  for (const resolution of resolutions) result.set(resolution.finding_id, resolution);
  return result;
}

function extractMarkdownLinks(markdown: string): Array<{ label: string; url: string }> {
  const links: Array<{ label: string; url: string }> = [];
  for (const match of markdown.matchAll(/(?<!!)\[([^\]]+)]\(\s*<?(https?:\/\/[^\s)>]+)>?(?:\s+["'][^"']*["'])?\s*\)/gi)) {
    links.push({ label: match[1].trim(), url: match[2].trim() });
  }
  const seen = new Set<string>();
  return links.filter((link) => {
    const key = normalizeUrl(link.url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normalizeUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = '';
    return url.toString().replace(/\/$/, '').toLowerCase();
  } catch {
    return value.trim().toLowerCase();
  }
}

function publisherFromLink(label: string, url: string): string {
  if (label && !/^来源\s*$/i.test(label)) return label;
  try {
    return new URL(url).hostname;
  } catch {
    return '未知来源';
  }
}

async function withArticleQualityLock<T>(articleId: number, run: () => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  const key = (
    QUALITY_REVIEW_LOCK_NAMESPACE * ADVISORY_LOCK_KEYSPACE + BigInt(articleId)
  ).toString();
  let locked = false;
  try {
    const result = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1::bigint) AS locked',
      [key],
    );
    locked = result.rows[0]?.locked === true;
    if (!locked) throw new QualityReviewInProgressError();
    return await run();
  } finally {
    if (locked) {
      // 解锁失败时丢弃连接，避免仍持锁的连接被复用后让同一文章的后续审校误报「进行中」。
      try {
        await client.query('SELECT pg_advisory_unlock($1::bigint)', [key]);
        client.release();
      } catch (error) {
        console.warn('[qualityReview] 释放审校锁失败，丢弃连接：', error);
        client.release(error as Error);
      }
    } else {
      client.release();
    }
  }
}
