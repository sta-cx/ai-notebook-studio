/**
 * 使用 Jina Reader 抓取网页内容
 * @param url 目标 URL
 * @returns Markdown 格式的文章内容（限制 5000 字符），失败返回 null
 */
export async function fetchArticleContent(url: string): Promise<string | null> {
  try {
    const jinaUrl = `https://r.jina.ai/${url}`;

    const response = await fetch(jinaUrl, {
      headers: {
        'Accept': 'text/plain',
      },
      signal: AbortSignal.timeout(10000), // 10 秒超时
    });

    if (!response.ok) {
      console.warn(`Jina Reader 返回 ${response.status}: ${url}`);
      return null;
    }

    const content = await response.text();

    // 只取前 5000 字符（控制 AI 成本）
    return content.slice(0, 5000);
  } catch (error) {
    console.warn(`爬取失败: ${url}`, error);
    return null;
  }
}
