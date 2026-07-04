'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const links = [
  { href: '/', label: '今日概览' },
  { href: '/topics', label: '热点中心' },
  { href: '/articles', label: '内容库' },
  { href: '/columns', label: '栏目管理' },
  { href: '/settings', label: '设置' },
];

export function Nav() {
  const pathname = usePathname();
  return (
    <header className="border-b">
      <nav className="mx-auto flex h-14 max-w-5xl items-center gap-1 px-4">
        <span className="mr-4 font-semibold">AI Notebook Studio</span>
        {links.map((l) => {
          const active = l.href === '/' ? pathname === '/' : pathname.startsWith(l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                'rounded-md px-3 py-1.5 text-sm transition-colors',
                active
                  ? 'bg-secondary text-secondary-foreground font-medium'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {l.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
