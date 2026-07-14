'use client';

import { useState, type ReactNode } from 'react';
import { parseMarkdownPreview, type InlineNode, type MarkdownBlock } from '@/lib/markdown/preview';
import { cn } from '@/lib/utils';

export interface MarkdownPreviewProps {
  markdown: string;
  className?: string;
  emptyLabel?: string;
}

export function MarkdownPreview({
  markdown,
  className,
  emptyLabel = '暂无正文。',
}: MarkdownPreviewProps) {
  const blocks = parseMarkdownPreview(markdown);

  if (blocks.length === 0) {
    return (
      <div
        className={cn(
          'flex min-h-40 items-center justify-center rounded-md border bg-muted/30 px-4 py-8 text-sm text-muted-foreground',
          className,
        )}
      >
        {emptyLabel}
      </div>
    );
  }

  return (
    <article
      className={cn(
        'min-h-40 overflow-hidden rounded-md border bg-background px-4 py-4 text-sm leading-7 sm:px-6',
        className,
      )}
    >
      {blocks.map((block, index) => renderBlock(block, index))}
    </article>
  );
}

function renderBlock(block: MarkdownBlock, index: number): ReactNode {
  switch (block.type) {
    case 'heading':
      return renderHeading(block, index);
    case 'paragraph':
      return (
        <p key={index} className="my-3 min-w-0 break-words">
          {renderInline(block.children)}
        </p>
      );
    case 'blockquote':
      return (
        <blockquote
          key={index}
          className="my-4 min-w-0 border-l-4 border-border bg-muted/40 py-2 pl-4 text-muted-foreground"
        >
          {renderInline(block.children)}
        </blockquote>
      );
    case 'list': {
      const ListTag = block.ordered ? 'ol' : 'ul';
      return (
        <ListTag
          key={index}
          className={cn('my-3 space-y-1 pl-6', block.ordered ? 'list-decimal' : 'list-disc')}
        >
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex} className="min-w-0 break-words pl-1">
              {renderInline(item)}
            </li>
          ))}
        </ListTag>
      );
    }
    case 'code':
      return (
        <pre
          key={index}
          className="my-4 overflow-x-auto rounded-md border bg-muted/50 px-3 py-2 text-xs leading-6"
        >
          <code>{block.value}</code>
        </pre>
      );
    case 'hr':
      return <hr key={index} className="my-6 border-border" />;
    case 'table':
      return (
        <div key={index} className="my-4 overflow-x-auto rounded-md border">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-muted/60">
              <tr>
                {block.header.map((cell, cellIndex) => (
                  <th key={cellIndex} className="border-b px-3 py-2 font-medium">
                    {renderInline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-t">
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className="px-3 py-2 align-top">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'callout':
      return (
        <div
          key={index}
          className={cn(
            'my-4 min-w-0 rounded-md border px-3 py-2 text-sm',
            block.kind === 'intro'
              ? 'border-l-4 border-l-primary bg-secondary/60'
              : 'border-l-4 border-l-muted-foreground bg-muted/50 text-muted-foreground',
          )}
        >
          {renderInline(block.children)}
        </div>
      );
  }
}

function renderHeading(block: Extract<MarkdownBlock, { type: 'heading' }>, index: number): ReactNode {
  const content = renderInline(block.children);
  const className = 'mb-3 mt-6 min-w-0 break-words font-semibold tracking-normal first:mt-0';

  if (block.depth === 1) {
    return (
      <h1 key={index} className={cn(className, 'text-2xl leading-9')}>
        {content}
      </h1>
    );
  }
  if (block.depth === 2) {
    return (
      <h2 key={index} className={cn(className, 'text-xl leading-8')}>
        {content}
      </h2>
    );
  }
  if (block.depth === 3) {
    return (
      <h3 key={index} className={cn(className, 'text-lg leading-7')}>
        {content}
      </h3>
    );
  }
  return (
    <h4 key={index} className={cn(className, 'text-base leading-7')}>
      {content}
    </h4>
  );
}

function renderInline(nodes: InlineNode[]): ReactNode {
  return nodes.map((node, index) => {
    switch (node.type) {
      case 'text':
        return node.value;
      case 'code':
        return (
          <code key={index} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
            {node.value}
          </code>
        );
      case 'strong':
        return <strong key={index}>{renderInline(node.children)}</strong>;
      case 'emphasis':
        return <em key={index}>{renderInline(node.children)}</em>;
      case 'link':
        if (!node.url) {
          return <span key={index}>{renderInline(node.children)}</span>;
        }
        return (
          <a
            key={index}
            href={node.url}
            target={node.url.startsWith('#') || node.url.startsWith('/') ? undefined : '_blank'}
            rel={node.url.startsWith('#') || node.url.startsWith('/') ? undefined : 'noreferrer'}
            className="font-medium text-primary underline underline-offset-4"
          >
            {renderInline(node.children)}
          </a>
        );
      case 'image':
        if (!node.url) {
          return (
            <span key={index} className="text-muted-foreground">
              {node.alt || '图片'}
            </span>
          );
        }
        return <PreviewImage key={index} url={node.url} alt={node.alt} />;
    }
  });
}

function PreviewImage({ url, alt }: { url: string; alt: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (failedUrl === url) {
    return (
      <span className="my-3 inline-flex min-h-20 w-full items-center justify-center rounded-md border border-dashed px-3 text-sm text-muted-foreground">
        图片暂时无法加载{alt ? `：${alt}` : ''}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt}
      className="my-3 max-h-[520px] max-w-full rounded-md border object-contain"
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(url)}
    />
  );
}
