// AI 模型抽象层 —— 所有 AI 调用经此接口，默认 ClaudeProvider，单测注入 MockProvider。

export interface AiProvider {
  /** 单轮文本生成。失败抛 AiProviderError。 */
  generateText(input: { system?: string; prompt: string; maxTokens?: number }): Promise<string>;
}

export class AiProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiProviderError';
  }
}
