import { afterEach, describe, expect, it, vi } from 'vitest';

describe('WechatPublisher token cache', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('does not reuse an access token across different AppIDs', async () => {
    const tokenRequests: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/cgi-bin/token')) {
        const appId = new URL(url).searchParams.get('appid') ?? '';
        tokenRequests.push(appId);
        return Response.json({ access_token: `token-${appId}`, expires_in: 7200 });
      }
      if (url.includes('/material/add_material')) {
        return Response.json({ media_id: 'cover-media-id' });
      }
      if (url.includes('/draft/add')) {
        return Response.json({ media_id: 'draft-media-id' });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { WechatPublisher } = await import('./wechat');
    const options = {
      title: '测试文章',
      content: '<p>正文</p>',
      coverImageUrl: 'data:image/png;base64,iVBORw0KGgo=',
    };

    await expect(new WechatPublisher({ appId: 'wx-one', appSecret: 's1' }).publish(options))
      .resolves.toMatchObject({ success: true });
    await expect(new WechatPublisher({ appId: 'wx-two', appSecret: 's2' }).publish(options))
      .resolves.toMatchObject({ success: true });

    expect(tokenRequests).toEqual(['wx-one', 'wx-two']);
  });
});
