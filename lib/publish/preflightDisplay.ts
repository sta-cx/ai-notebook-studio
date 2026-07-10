import type { FormatterScriptSource } from './config';
import type { FormatterPreflightContext, PublishPreflightResult } from './preflight';

const FORMATTER_SOURCE_LABELS: Record<FormatterScriptSource, string> = {
  app_config: 'Settings',
  env: '环境变量',
  default: '默认路径',
  explicit: '手动传入',
};

export function formatterSourceLabel(source: FormatterScriptSource): string {
  return FORMATTER_SOURCE_LABELS[source];
}

export function getFormatterPreflightContext(
  preflight: Pick<PublishPreflightResult, 'checks'> | null,
): FormatterPreflightContext | null {
  return preflight?.checks.find((check) => check.key === 'formatter')?.context?.formatter ?? null;
}
