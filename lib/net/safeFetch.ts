import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Agent } from 'undici';

const MAX_REDIRECTS = 5;

export interface SafeFetchOptions {
  allowedPrivateOrigins?: string[];
}

interface ResolvedAddress {
  address: string;
  family: number;
}

export async function safeFetch(
  input: string | URL,
  init: RequestInit = {},
  options: SafeFetchOptions = {},
): Promise<Response> {
  let url = input instanceof URL ? new URL(input) : new URL(input);

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    // 校验域名解析到的地址，并把这些地址「钉住」传给本次 fetch，
    // 避免 fetch 二次独立解析造成 DNS-rebinding TOCTOU（校验时公网 IP、请求时内网 IP）。
    const pinned = await assertSafeOutboundUrl(url, options);
    const dispatcher = pinned ? createPinnedDispatcher(pinned) : undefined;
    const requestInit: RequestInit = { ...init, redirect: 'manual' };
    // dispatcher 不在标准 RequestInit 类型里，但 Node 的 undici-backed fetch 支持它。
    if (dispatcher) (requestInit as RequestInit & { dispatcher: Agent }).dispatcher = dispatcher;

    let response: Response;
    try {
      response = await fetch(url.toString(), requestInit);
    } catch (err) {
      // fetch 抛错（网络错误/中止）时 body 不存在，可安全等待关闭；关不掉也不阻塞主流程。
      await dispatcher?.close().catch(() => undefined);
      throw err;
    }

    if (![301, 302, 303, 307, 308].includes(response.status)) {
      // 终态响应：body 交给调用方消费。fire-and-forget 关闭 Agent——
      // 不能 await：close() 是 graceful，会等在途 body 读完，而 body 要等本函数返回后
      // 才由调用方消费 → await 会死锁。不 await 则 close 在 body 读完后自行完成。
      void dispatcher?.close().catch(() => undefined);
      return response;
    }

    // 重定向：本跳的 body 不会被读取，先 cancel 释放在途请求，Agent 才能干净关闭
    //（否则大 body 的重定向会让 graceful close 永远挂起，泄漏 Agent/socket）。
    await response.body?.cancel().catch(() => undefined);
    void dispatcher?.close().catch(() => undefined);

    const location = response.headers.get('location');
    if (!location) throw new Error(`Redirect response missing Location: ${url}`);
    if (redirects === MAX_REDIRECTS) throw new Error(`Too many redirects: ${url}`);
    url = new URL(location, url);
  }

  throw new Error(`Too many redirects: ${url}`);
}

/** 用校验通过的地址创建一次性 undici Agent：fetch 的 DNS 解析被固定到这些 IP，SNI/Host 仍用原域名。 */
function createPinnedDispatcher(addresses: ResolvedAddress[]): Agent {
  return new Agent({
    connections: 1,
    keepAliveTimeout: 1,
    keepAliveMaxTimeout: 1,
    connect: {
      lookup: (_hostname, _opts, cb) => {
        cb(null, addresses);
      },
    },
  });
}

/**
 * 校验出站 URL 是否安全；返回校验通过的解析地址（供 fetch 钉住），
 * 或在明确放行的私有 origin 上返回 null（此时走默认解析，不钉住）。
 */
export async function assertSafeOutboundUrl(
  url: URL,
  options: SafeFetchOptions = {},
): Promise<ResolvedAddress[] | null> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Unsupported outbound URL protocol: ${url.protocol}`);
  }
  if (url.username || url.password) throw new Error('Outbound URLs cannot contain credentials');

  const privateOriginAllowed = options.allowedPrivateOrigins?.includes(url.origin) === true;
  if (privateOriginAllowed) return null;

  const rawHostname = url.hostname.toLowerCase();
  const hostname = rawHostname.startsWith('[') && rawHostname.endsWith(']')
    ? rawHostname.slice(1, -1)
    : rawHostname;
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    throw new Error(`Private outbound host is not allowed: ${hostname}`);
  }

  const literalFamily = isIP(hostname);
  const addresses: ResolvedAddress[] = literalFamily
    ? [{ address: hostname, family: literalFamily }]
    : (await lookup(hostname, { all: true, verbatim: true })).map((entry) => ({
        address: entry.address,
        family: entry.family,
      }));
  if (!addresses.length) throw new Error(`Outbound host did not resolve: ${hostname}`);
  for (const { address } of addresses) {
    if (isPrivateAddress(address)) {
      throw new Error(`Private outbound address is not allowed: ${address}`);
    }
  }
  return addresses;
}

/** 归一常见非标准 MIME 别名，避免「声明 vs 字节检测」误判（image/jpg、image/pjpeg → image/jpeg）。 */
export function normalizeImageMime(mime: string | null | undefined): string | null {
  if (!mime) return null;
  const m = mime.split(';')[0].trim().toLowerCase();
  if (m === 'image/jpg' || m === 'image/pjpeg' || m === 'image/x-citrix-jpeg') return 'image/jpeg';
  if (m === 'image/x-png') return 'image/png';
  return m;
}

export async function readResponseBytes(response: Response, maxBytes: number): Promise<Buffer> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new Error(`Response exceeds ${maxBytes} byte limit`);
  }

  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error(`Response exceeds ${maxBytes} byte limit`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total);
}

export async function readResponseText(response: Response, maxBytes: number): Promise<string> {
  return (await readResponseBytes(response, maxBytes)).toString('utf8');
}

export function detectImageMime(buffer: Uint8Array): string | null {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  const prefix = Buffer.from(buffer.subarray(0, 6)).toString('ascii');
  if (prefix === 'GIF87a' || prefix === 'GIF89a') return 'image/gif';
  if (
    buffer.length >= 12 &&
    Buffer.from(buffer.subarray(0, 4)).toString('ascii') === 'RIFF' &&
    Buffer.from(buffer.subarray(8, 12)).toString('ascii') === 'WEBP'
  ) return 'image/webp';
  return null;
}

export function isPrivateAddress(address: string): boolean {
  const normalized = address.toLowerCase().split('%')[0];
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice(7);
    return isIP(mapped) === 4 ? isPrivateAddress(mapped) : true;
  }
  if (isIP(normalized) === 6) {
    return (
      normalized === '::' ||
      normalized === '::1' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      /^fe[89ab]/.test(normalized) ||
      normalized.startsWith('ff')
    );
  }
  if (isIP(normalized) !== 4) return true;

  const [a, b, c] = normalized.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}
