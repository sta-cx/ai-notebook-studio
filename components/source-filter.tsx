'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronsUpDown, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface SourceOption {
  source: string;
  count: number;
}

interface SourceFilterProps {
  value: string;
  options: SourceOption[];
  onChange: (source: string) => void;
  disabled?: boolean;
}

export function filterSourceOptions(options: SourceOption[], query: string): SourceOption[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return options;
  return options.filter((option) => option.source.toLocaleLowerCase().includes(normalized));
}

export function SourceFilter({ value, options, onChange, disabled = false }: SourceFilterProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selected = options.find((option) => option.source === value);
  const filtered = useMemo(() => filterSourceOptions(options, query), [options, query]);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const toggle = () => {
    if (disabled) return;
    setOpen((current) => {
      const next = !current;
      if (next) queueMicrotask(() => inputRef.current?.focus());
      return next;
    });
  };

  const choose = (source: string) => {
    onChange(source);
    setQuery('');
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative w-64">
      <div className="flex gap-1">
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-label="来源"
          aria-expanded={open}
          aria-controls="source-filter-listbox"
          disabled={disabled}
          onClick={toggle}
          className="min-w-0 flex-1 justify-between font-normal"
        >
          <span className="truncate">{value || '全部来源'}</span>
          {selected ? <span className="ml-2 text-xs text-muted-foreground">{selected.count}</span> : null}
          <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
        </Button>
        {value ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="清除来源筛选"
            disabled={disabled}
            onClick={() => choose('')}
          >
            <X className="size-4" />
          </Button>
        ) : null}
      </div>

      {open ? (
        <div className="absolute z-30 mt-1 w-full rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          <div className="relative mb-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setOpen(false);
                  setQuery('');
                }
              }}
              placeholder="搜索来源…"
              aria-label="搜索来源"
              className="h-9 pl-8"
            />
          </div>
          <div id="source-filter-listbox" role="listbox" aria-label="来源选项" className="max-h-64 overflow-y-auto">
            <SourceOptionButton source="" count={null} selected={!value} onChoose={choose} />
            {filtered.map((option) => (
              <SourceOptionButton
                key={option.source}
                source={option.source}
                count={option.count}
                selected={value === option.source}
                onChoose={choose}
              />
            ))}
            {filtered.length === 0 ? (
              <p className="px-2 py-5 text-center text-sm text-muted-foreground">没有匹配的来源</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SourceOptionButton({ source, count, selected, onChoose }: { source: string; count: number | null; selected: boolean; onChoose: (source: string) => void }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={() => onChoose(source)}
      className={cn('flex w-full items-center rounded-sm px-2 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground', selected && 'bg-accent')}
    >
      <Check className={cn('mr-2 size-4 shrink-0', selected ? 'opacity-100' : 'opacity-0')} />
      <span className="min-w-0 flex-1 truncate">{source || '全部来源'}</span>
      {count !== null ? <span className="ml-3 text-xs tabular-nums text-muted-foreground">{count}</span> : null}
    </button>
  );
}
