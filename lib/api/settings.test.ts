import { describe, it, expect } from 'vitest';
import {
  mask,
  buildSettingsView,
  parseSettingsRemovals,
  parseSettingsUpdate,
} from './settings';

describe('mask', () => {
  it('null/empty → null', () => {
    expect(mask(null)).toBeNull();
    expect(mask(undefined)).toBeNull();
    expect(mask('')).toBeNull();
  });
  it('length ≤ 4 → fully masked', () => {
    expect(mask('ab')).toBe('····');
  });
  it('shows last 4 only', () => {
    expect(mask('secretkey1234')).toBe('····1234');
  });
});

describe('buildSettingsView', () => {
  it('masks secrets, passes through non-secrets, validates cron', () => {
    const v = buildSettingsView({
      ai_base_url: 'https://gw',
      ai_api_key: 'test-api-key-1234',
      ai_auth_token: 'tok',
      ai_model: 'glm-4',
      cron_schedule: '0 8 * * *',
    });
    expect(v.ai.baseUrl).toBe('https://gw');
    expect(v.ai.model).toBe('glm-4');
    expect(v.ai.apiKeyMasked).toBe('····1234');
    expect(v.ai.authMasked).toBe('····'); // len 3 ≤ 4
    expect(v.cron.schedule).toBe('0 8 * * *');
    expect(v.cron.valid).toBe(true);
  });

  it('invalid cron → valid:false', () => {
    const v = buildSettingsView({ cron_schedule: 'not a cron' });
    expect(v.cron.valid).toBe(false);
  });

  it('missing values render as empty/null safely', () => {
    const v = buildSettingsView({});
    expect(v.ai.baseUrl).toBe('');
    expect(v.ai.apiKeyMasked).toBeNull();
    expect(v.cron.schedule).toBe('');
    expect(v.cron.valid).toBe(false);
  });

  it('image 配置：endpoint/model 明文，key 脱敏', () => {
    const v = buildSettingsView({
      gpt_image_endpoint: 'https://gw.example/v1/images/generations',
      gpt_image_api_key: 'test-image-key-9999',
      gpt_image_model: 'gpt-image-2',
    });
    expect(v.image.endpoint).toBe('https://gw.example/v1/images/generations');
    expect(v.image.model).toBe('gpt-image-2');
    expect(v.image.apiKeyMasked).toBe('····9999');
    expect(v.image.configured).toBe(true);
  });

  it('image 配置缺省 → 空串/null（表示走 env/内置默认）', () => {
    const v = buildSettingsView({}, {});
    expect(v.image.endpoint).toBe('');
    expect(v.image.model).toBe('');
    expect(v.image.apiKeyMasked).toBeNull();
    expect(v.image.configured).toBe(false);
  });

  it('image configured 能识别环境变量中的 key', () => {
    const v = buildSettingsView({}, { GPT_IMAGE_API_KEY: 'env-image-key' });
    expect(v.image.configured).toBe(true);
    expect(v.image.apiKeyMasked).toBeNull();
  });

  it('publish formatter 配置返回有效路径与来源', () => {
    const v = buildSettingsView(
      { format_script_path: '/db/wechat-format.py' },
      { WECHAT_FORMATTER_SCRIPT: '/env/wechat-format.py' },
    );
    expect(v.publish.formatScriptPath).toBe('/db/wechat-format.py');
    expect(v.publish.formatScriptPathSource).toBe('app_config');
  });

  it('publish formatter 缺省时回落到环境变量', () => {
    const v = buildSettingsView({}, { WECHAT_FORMATTER_SCRIPT: '/env/wechat-format.py' });
    expect(v.publish.formatScriptPath).toBe('/env/wechat-format.py');
    expect(v.publish.formatScriptPathSource).toBe('env');
  });
});

describe('parseSettingsUpdate', () => {
  it('collects only provided non-empty string fields', () => {
    const r = parseSettingsUpdate({
      ai_base_url: 'https://new',
      ai_model: 'glm-5',
      ai_api_key: '', // 空串 = 不改
    });
    expect(r.updates).toEqual({ ai_base_url: 'https://new', ai_model: 'glm-5' });
    expect(r.cronError).toBeUndefined();
  });

  it('rejects invalid cron with cronError and skips it', () => {
    const r = parseSettingsUpdate({ ai_model: 'm', cron_schedule: 'bad expr' });
    expect(r.updates).toEqual({ ai_model: 'm' });
    expect(r.cronError).toBe('非法 cron 表达式');
  });

  it('accepts valid cron', () => {
    const r = parseSettingsUpdate({ cron_schedule: '*/30 * * * *' });
    expect(r.updates).toEqual({ cron_schedule: '*/30 * * * *' });
    expect(r.cronError).toBeUndefined();
  });

  it('ignores non-string / unknown keys', () => {
    const r = parseSettingsUpdate({ ai_model: 123, bogus: 'x' });
    expect(r.updates).toEqual({});
  });

  it('collects gpt_image_* keys, ignores unknown image keys', () => {
    const r = parseSettingsUpdate({
      gpt_image_endpoint: 'https://new-gw/v1',
      gpt_image_api_key: 'sk-new',
      gpt_image_model: 'gpt-image-3',
      gpt_image_bogus: 'x',
    });
    expect(r.updates).toEqual({
      gpt_image_endpoint: 'https://new-gw/v1',
      gpt_image_api_key: 'sk-new',
      gpt_image_model: 'gpt-image-3',
    });
  });

  it('trims image config and ignores whitespace-only values', () => {
    const r = parseSettingsUpdate({
      gpt_image_endpoint: ' https://new-gw/v1/images/generations ',
      gpt_image_api_key: '   ',
      gpt_image_model: ' image-model ',
    });
    expect(r.updates).toEqual({
      gpt_image_endpoint: 'https://new-gw/v1/images/generations',
      gpt_image_model: 'image-model',
    });
  });

  it('collects format_script_path for local WeChat formatter configuration', () => {
    const r = parseSettingsUpdate({
      format_script_path: '/Users/me/.ai-notebook-studio/wechat-format.py',
    });
    expect(r.updates).toEqual({
      format_script_path: '/Users/me/.ai-notebook-studio/wechat-format.py',
    });
  });
});

describe('parseSettingsRemovals', () => {
  it('uses null to reset the formatter path override', () => {
    expect(parseSettingsRemovals({ format_script_path: null })).toEqual(['format_script_path']);
    expect(parseSettingsRemovals({ format_script_path: '' })).toEqual([]);
    expect(parseSettingsRemovals({ format_script_path: '/custom/format.py' })).toEqual([]);
  });
});
