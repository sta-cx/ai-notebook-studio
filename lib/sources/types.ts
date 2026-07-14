/** 所有采集源归一到此形状后交给 HotTopicAgent。 */
export interface NormalizedItem {
  title: string;
  url: string;
  source: string;
  rawContent: string; // 原文/摘要文本（AI 摘要 & 去 AI 味的参考）
  summary?: string; // 源已带摘要则填（aihot 有，RSS 没有）
  score?: number; // 源已带评分则填（aihot 有，RSS 没有）
  publishTime?: string; // ISO
  imageUrl?: string; // RSS media/enclosure 或源 API 提供的主图
  imageDescription?: string;
}
