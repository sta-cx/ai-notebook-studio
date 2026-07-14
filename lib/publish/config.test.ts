import { describe, it, expect } from 'vitest';
import {
  resolvePublishDepsConfig,
  defaultFormatScriptPath,
  candidateFormatScriptPaths,
} from './config';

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

  it('生图配置会忽略纯空白覆盖并清理首尾空白', () => {
    const c = resolvePublishDepsConfig(
      {
        gpt_image_api_key: '   ',
        gpt_image_endpoint: ' https://db.example/v1/images/generations ',
        gpt_image_model: ' image-model ',
      },
      { GPT_IMAGE_API_KEY: ' env-key ' },
    );
    expect(c.imageApiKey).toBe('env-key');
    expect(c.imageEndpoint).toBe('https://db.example/v1/images/generations');
    expect(c.imageModel).toBe('image-model');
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

  it('formatScriptPath 支持 XIAOHU_FORMAT_PY 作为 env 别名', () => {
    const c = resolvePublishDepsConfig({}, { XIAOHU_FORMAT_PY: '/xiaohu/format.py' });
    expect(c.formatScriptPath).toBe('/xiaohu/format.py');
    expect(c.formatScriptPathSource).toBe('env');
  });

  it('formatScriptPath 默认探测本机 skill 路径，优先已存在文件', () => {
    const candidates = candidateFormatScriptPaths('/home/other');
    expect(candidates[0]).toBe(
      '/home/other/.claude/skills/xiaohu-wechat-format/scripts/format.py',
    );
    expect(defaultFormatScriptPath('/home/other', () => false)).toBe(candidates[0]);
    expect(
      defaultFormatScriptPath('/home/other', (p) => p.endsWith('wechat-format.py')),
    ).toBe('/home/other/.ai-notebook-studio/wechat-format.py');

    const config = resolvePublishDepsConfig(
      {},
      {},
      {
        homedir: '/home/other',
        pathExists: (p) => p.includes('xiaohu-wechat-format'),
      },
    );
    expect(config.formatScriptPath).toBe(
      '/home/other/.claude/skills/xiaohu-wechat-format/scripts/format.py',
    );
    expect(config.formatScriptPathSource).toBe('default');
  });
});
