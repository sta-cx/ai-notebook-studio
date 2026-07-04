import type { AiProvider } from './provider';

/** 测试用 Provider：返回固定字符串或按 prompt 计算的回复，不打真实 API。 */
export class MockProvider implements AiProvider {
  constructor(private reply: string | ((prompt: string) => string) = '') {}

  async generateText({ prompt }: { system?: string; prompt: string; maxTokens?: number }): Promise<string> {
    return typeof this.reply === 'function' ? this.reply(prompt) : this.reply;
  }
}
