import type { TopicRow } from '@/lib/db/types';
import { fetchArticleContent } from '@/lib/utils/web-scraper';

export type EvidenceFetchStatus = 'fetched' | 'fallback' | 'failed';
export type EvidencePackStatus = 'ready' | 'insufficient';

export interface EvidenceSource {
  id: string;
  title: string;
  publisher: string;
  url: string;
  content: string;
  fetchStatus: EvidenceFetchStatus;
  fetchedAt?: string;
  [key: string]: unknown;
}

export interface EvidencePack {
  sources: EvidenceSource[];
  status: EvidencePackStatus;
  warnings: string[];
}

export interface BuildEvidenceOptions {
  /** 单个来源进入写作上下文的最大字符数。 */
  maxContentChars?: number;
  /** 达到 ready 所需的最少正文字符数。 */
  minReadyChars?: number;
}

export const DEFAULT_EVIDENCE_MAX_CHARS = 5_000;
export const DEFAULT_EVIDENCE_MIN_READY_CHARS = 120;

/**
 * 从热点 URL 构建闭集写作证据。抓取失败时保留数据库 raw_content；
 * 两者都不可用时仍返回 failed 来源，便于写作端明确披露资料不足。
 */
export async function buildEvidencePack(
  topic: TopicRow,
  options: BuildEvidenceOptions = {},
): Promise<EvidencePack> {
  const maxContentChars = normalizePositiveInteger(
    options.maxContentChars,
    DEFAULT_EVIDENCE_MAX_CHARS,
  );
  const minReadyChars = normalizePositiveInteger(
    options.minReadyChars,
    DEFAULT_EVIDENCE_MIN_READY_CHARS,
  );
  const title = topic.title.trim();
  const publisher = topic.source?.trim() || '未知来源';
  const url = topic.url?.trim() || '';
  const fallbackRaw = topic.raw_content?.trim().slice(0, maxContentChars) || '';
  const warnings: string[] = [];

  let fetchedContent = '';
  if (url) {
    fetchedContent =
      (await fetchArticleContent(url, { maxChars: maxContentChars }))?.trim() || '';
  } else {
    warnings.push('热点未提供原文 URL，无法在线抓取。');
  }

  let source: EvidenceSource;
  if (fetchedContent) {
    source = {
      id: 'E1',
      title,
      publisher,
      url,
      content: fetchedContent,
      fetchStatus: 'fetched',
      fetchedAt: new Date().toISOString(),
    };
  } else if (fallbackRaw) {
    source = {
      id: 'E1',
      title,
      publisher,
      url,
      content: fallbackRaw,
      fetchStatus: 'fallback',
    };
    warnings.push(
      url
        ? '原文抓取失败，已使用热点 raw_content 作为降级证据。'
        : '已使用热点 raw_content 作为降级证据。',
    );
  } else {
    source = {
      id: 'E1',
      title,
      publisher,
      url,
      content: '',
      fetchStatus: 'failed',
    };
    warnings.push('没有可用的原文或 raw_content，禁止补写未知事实。');
  }

  const status: EvidencePackStatus =
    source.content.length >= minReadyChars ? 'ready' : 'insufficient';
  if (source.content && status === 'insufficient') {
    warnings.push(
      `可用证据少于 ${minReadyChars} 个字符，只能基于现有内容做有限陈述。`,
    );
  }

  return { sources: [source], status, warnings };
}

export const buildTopicEvidencePack = buildEvidencePack;

/** 将证据包格式化为带稳定编号的模型上下文。 */
export function formatEvidencePack(pack: EvidencePack): string {
  const warnings = pack.warnings.length > 0 ? pack.warnings.join('；') : '无';
  const sources = pack.sources
    .map((source) => {
      const body = source.content || '（无可用正文）';
      return [
        `[证据 ${source.id}]`,
        `标题：${source.title}`,
        `来源：${source.publisher}`,
        `URL：${source.url || '未提供'}`,
        `抓取状态：${source.fetchStatus}`,
        '正文：',
        body,
      ].join('\n');
    })
    .join('\n\n');

  return `证据包状态：${pack.status}\n证据警告：${warnings}\n\n${sources}`;
}

function normalizePositiveInteger(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}
