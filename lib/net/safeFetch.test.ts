import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assertSafeOutboundUrl,
  detectImageMime,
  isPrivateAddress,
  normalizeImageMime,
  readResponseBytes,
  safeFetch,
} from './safeFetch';

vi.mock('node:dns/promises', () => ({
  lookup: vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('safeFetch helpers', () => {
  it('blocks private, loopback, link-local and mapped addresses', () => {
    expect(isPrivateAddress('127.0.0.1')).toBe(true);
    expect(isPrivateAddress('10.2.3.4')).toBe(true);
    expect(isPrivateAddress('169.254.169.254')).toBe(true);
    expect(isPrivateAddress('::1')).toBe(true);
    expect(isPrivateAddress('::ffff:192.168.1.2')).toBe(true);
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
    expect(isPrivateAddress('2606:4700:4700::1111')).toBe(false);
  });

  it('limits special-use 192 ranges to their actual /24 prefixes', () => {
    expect(isPrivateAddress('192.0.0.1')).toBe(true);
    expect(isPrivateAddress('192.0.2.1')).toBe(true);
    expect(isPrivateAddress('192.0.78.12')).toBe(false);
    expect(isPrivateAddress('192.2.0.1')).toBe(false);
  });

  it('revalidates redirect targets and blocks redirects to private hosts', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/secret' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(safeFetch('https://public.example/start')).rejects.toThrow(/Private outbound/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('enforces streaming byte limits', async () => {
    await expect(readResponseBytes(new Response('12345'), 4)).rejects.toThrow(/limit/);
  });

  it('recognizes supported image signatures', () => {
    expect(detectImageMime(Buffer.from('89504e470d0a1a0a', 'hex'))).toBe('image/png');
    expect(detectImageMime(Buffer.from('ffd8ff', 'hex'))).toBe('image/jpeg');
    expect(detectImageMime(Buffer.from('not an image'))).toBeNull();
  });

  it('normalizes non-standard image mime aliases', () => {
    expect(normalizeImageMime('image/jpg')).toBe('image/jpeg');
    expect(normalizeImageMime('IMAGE/PJPEG')).toBe('image/jpeg');
    expect(normalizeImageMime('image/x-png')).toBe('image/png');
    expect(normalizeImageMime('image/jpeg; charset=binary')).toBe('image/jpeg');
    expect(normalizeImageMime('image/webp')).toBe('image/webp');
    expect(normalizeImageMime(null)).toBeNull();
  });

  it('returns the validated resolved addresses for pinning', async () => {
    const addresses = await assertSafeOutboundUrl(new URL('https://public.example/x'));
    expect(addresses).toEqual([{ address: '93.184.216.34', family: 4 }]);
  });

  it('returns null (no pinning) for an explicitly allowed private origin', async () => {
    const addresses = await assertSafeOutboundUrl(new URL('http://127.0.0.1:9000/gen'), {
      allowedPrivateOrigins: ['http://127.0.0.1:9000'],
    });
    expect(addresses).toBeNull();
  });
});

// 回归守卫：safeFetch 的固定 IP 分支用一次性 undici Agent，且用完必须 fire-and-forget 关闭。
// 若 await Agent.close()，close 会等在途响应体流读完、而响应体要等函数返回后才被消费 → 死锁。
// 校验层要求公网 IP，无法对本地服务器走真实 pinned 分支，故此处按相同模式重建并断言响应体可完整读出。
describe('pinned-dispatcher + fire-and-forget close (mechanism regression)', () => {
  it('delivers the full response body without deadlocking when Agent.close is not awaited', async () => {
    const http = await import('node:http');
    const { Agent } = await import('undici');
    const big = 'z'.repeat(500_000);

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      let i = 0;
      const chunks = 8;
      const size = big.length / chunks;
      const tick = () => {
        if (i < chunks) {
          res.write(big.slice(i * size, (i + 1) * size));
          i++;
          setTimeout(tick, 2);
        } else {
          res.end();
        }
      };
      tick();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const agent = new Agent({
        connections: 1,
        keepAliveTimeout: 1,
        keepAliveMaxTimeout: 1,
        connect: { lookup: (_h, _o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]) },
      });
      let response: Response;
      try {
        response = await fetch(`http://localhost:${port}/`, {
          redirect: 'manual',
          // @ts-expect-error dispatcher is a Node/undici extension of RequestInit
          dispatcher: agent,
        });
      } finally {
        void agent.close().catch(() => undefined); // 必须 fire-and-forget
      }
      const text = await response.text();
      expect(text.length).toBe(big.length);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
