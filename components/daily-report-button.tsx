'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useRouter } from 'next/navigation';
import { LoaderCircle, Newspaper } from 'lucide-react';

interface ProgressEventData {
  message: string;
  current?: number;
  total?: number;
}

interface CompleteEventData {
  articleId: number;
}

interface FailEventData {
  message: string;
}

export function DailyReportButton() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const router = useRouter();

  const handleGenerate = () => {
    setLoading(true);
    setError('');
    setProgress('准备生成日报');

    const source = new EventSource('/api/articles/daily-report/stream');
    let settled = false;

    source.addEventListener('progress', (event) => {
      const data = parseEventData<ProgressEventData>(event);
      if (!data) return;
      if (data.current != null && data.total != null && data.total > 0) {
        setProgress(`${data.message} (${data.current}/${data.total})`);
      } else {
        setProgress(data.message);
      }
    });

    source.addEventListener('complete', (event) => {
      const data = parseEventData<CompleteEventData>(event);
      settled = true;
      source.close();
      setLoading(false);
      setProgress('');
      if (data) router.push(`/articles/${data.articleId}`);
    });

    source.addEventListener('fail', (event) => {
      const data = parseEventData<FailEventData>(event);
      settled = true;
      source.close();
      setLoading(false);
      setProgress('');
      setError(data?.message ?? '生成失败');
    });

    source.onerror = () => {
      if (settled) return;
      settled = true;
      source.close();
      setLoading(false);
      setProgress('');
      setError('生成连接中断，请稍后重试');
    };
  };

  return (
    <div className="space-y-2">
      <Button
        onClick={handleGenerate}
        disabled={loading}
        size="lg"
        className="w-full sm:w-auto"
      >
        {loading ? (
          <>
            <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
            生成中...
          </>
        ) : (
          <>
            <Newspaper className="mr-2 h-4 w-4" />
            生成昨日 AI 日报
          </>
        )}
      </Button>
      {progress && <p className="text-sm text-muted-foreground" aria-live="polite">{progress}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

function parseEventData<T>(event: Event): T | null {
  if (!('data' in event) || typeof event.data !== 'string') return null;
  try {
    return JSON.parse(event.data) as T;
  } catch {
    return null;
  }
}
