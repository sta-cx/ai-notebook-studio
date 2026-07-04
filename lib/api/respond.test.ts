import { describe, it, expect } from 'vitest';
import { ok, fail, handleRoute, ApiError } from './respond';

describe('respond', () => {
  it('ok wraps data with 200', async () => {
    const r = ok({ a: 1 });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ data: { a: 1 } });
  });

  it('fail wraps error + status', async () => {
    const r = fail('NOT_FOUND', 'no', 404);
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'no' } });
  });

  it('handleRoute maps ApiError to its status', async () => {
    const r = await handleRoute(async () => {
      throw new ApiError('VALIDATION_ERROR', 'bad');
    });
    expect(r.status).toBe(400);
    expect((await r.json()).error.code).toBe('VALIDATION_ERROR');
  });

  it('handleRoute maps unknown error to INTERNAL_ERROR 500', async () => {
    const r = await handleRoute(async () => {
      throw new Error('boom');
    });
    expect(r.status).toBe(500);
    expect((await r.json()).error.code).toBe('INTERNAL_ERROR');
  });

  it('handleRoute passes through a successful response', async () => {
    const r = await handleRoute(async () => ok({ ok: true }));
    expect(r.status).toBe(200);
    expect((await r.json()).data).toEqual({ ok: true });
  });
});
