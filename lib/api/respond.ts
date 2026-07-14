import { NextResponse } from 'next/server';

export type ErrorCode =
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'AI_PROVIDER_ERROR'
  | 'SOURCE_FETCH_ERROR'
  | 'INTERNAL_ERROR';

export const ERROR_STATUS: Record<ErrorCode, number> = {
  NOT_FOUND: 404,
  CONFLICT: 409,
  VALIDATION_ERROR: 400,
  AI_PROVIDER_ERROR: 502,
  SOURCE_FETCH_ERROR: 502,
  INTERNAL_ERROR: 500,
};

/** 业务层抛出此错误，由 handleRoute 映射为统一错误响应。 */
export class ApiError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** 成功响应：{ data }。 */
export function ok<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json({ data }, init);
}

/** 失败响应：{ error: { code, message } }。 */
export function fail(code: ErrorCode, message: string, httpStatus: number): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status: httpStatus });
}

/** 包裹 Route Handler：捕获 ApiError → 对应状态码；其余 → INTERNAL_ERROR 500。 */
export async function handleRoute(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError) {
      return fail(e.code, e.message, ERROR_STATUS[e.code]);
    }
    console.error('[route] unexpected error', e);
    return fail('INTERNAL_ERROR', 'internal error', 500);
  }
}
