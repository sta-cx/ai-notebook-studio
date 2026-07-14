import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectImageMime, isPrivateAddress, readResponseBytes, safeFetch } from './safeFetch';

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
});
