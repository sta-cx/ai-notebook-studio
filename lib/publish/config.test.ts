import { describe, it, expect } from 'vitest';
import { resolvePublishDepsConfig, defaultFormatScriptPath } from './config';

describe('resolvePublishDepsConfig', () => {
  it('DB 优先于 env', () => {
    const c = resolvePublishDepsConfig(
      { gpt_image_api_key: 'db-key', gpt_image_endpoint: 'https://db.example/v1' },
      { GPT_IMAGE_API_KEY: 'env-key', GPT_IMAGE_ENDPOINT: 'https://env.example/v1' },
    );
    expect(c.imageApiKey).toBe('db-key');
    expect(c.imageEndpoint).toBe('https://db.example/v1');
  });

  it('DB 空串视为未设置，落到 env', () => {
    const c = resolvePublishDepsConfig({ gpt_image_api_key: '' }, { GPT_IMAGE_API_KEY: 'env-key' });
    expect(c.imageApiKey).toBe('env-key');
  });

  it('都未设置：endpoint/model 用默认，key 为 undefined', () => {
    const c = resolvePublishDepsConfig({}, {});
    expect(c.imageEndpoint).toBe('https://api.openai.com/v1/images/generations');
    expect(c.imageModel).toBe('gpt-image-2');
    expect(c.imageApiKey).toBeUndefined();
  });

  it('formatScriptPath：env WECHAT_FORMATTER_SCRIPT 覆盖；DB 键 format_script_path 更优先', () => {
    const envConfig = resolvePublishDepsConfig({}, { WECHAT_FORMATTER_SCRIPT: '/custom/format.py' });
    expect(envConfig.formatScriptPath).toBe('/custom/format.py');
    expect(envConfig.formatScriptPathSource).toBe('env');

    const dbConfig = resolvePublishDepsConfig(
      { format_script_path: '/db/format.py' },
      { WECHAT_FORMATTER_SCRIPT: '/custom/format.py' },
    );
    expect(dbConfig.formatScriptPath).toBe('/db/format.py');
    expect(dbConfig.formatScriptPathSource).toBe('app_config');
  });

  it('formatScriptPath 默认值基于传入 homedir 拼接（不硬编码用户路径）', () => {
    expect(defaultFormatScriptPath('/home/other')).toBe(
      '/home/other/.ai-notebook-studio/wechat-format.py',
    );
    // 未显式设置时落到当前 homedir 的默认位置
    const config = resolvePublishDepsConfig({}, {});
    expect(config.formatScriptPath).toBe(defaultFormatScriptPath());
    expect(config.formatScriptPathSource).toBe('default');
  });
});
