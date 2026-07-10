import { ApiError } from './respond';

export function parsePositiveInteger(
  value: string | null,
  name: string,
  fallback?: number,
): number | undefined {
  if (value == null) return fallback;
  if (!/^\d+$/.test(value)) throw invalid(name);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw invalid(name);
  return parsed;
}

export function parsePageSize(value: string | null, fallback = 20, maximum = 100): number {
  return Math.min(parsePositiveInteger(value, 'pageSize', fallback) ?? fallback, maximum);
}

export function parseEntityId(value: string): number {
  return parsePositiveInteger(value, 'id') as number;
}

export function parseFiniteNumber(
  value: string | null,
  name: string,
): number | undefined {
  if (value == null) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw invalid(name);
  return parsed;
}

export function parseBoolean(value: string | null, name: string): boolean | undefined {
  if (value == null) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw invalid(name);
}

function invalid(name: string): ApiError {
  return new ApiError('VALIDATION_ERROR', `Invalid query parameter: ${name}`);
}
