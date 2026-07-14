// 轻量 SSE 帧解析，供日报 / 采集等流式端点共用。

export interface ServerSentEvent {
  event: string;
  data: string;
}

export function extractSseEvents(buffer: string): {
  events: ServerSentEvent[];
  rest: string;
} {
  const events: ServerSentEvent[] = [];
  let rest = buffer;
  let separator = /\r?\n\r?\n/.exec(rest);

  while (separator?.index != null) {
    const frame = rest.slice(0, separator.index);
    rest = rest.slice(separator.index + separator[0].length);
    let event = 'message';
    const data: string[] = [];
    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trimStart();
      if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (data.length) events.push({ event, data: data.join('\n') });
    separator = /\r?\n\r?\n/.exec(rest);
  }

  return { events, rest };
}

export function parseEventData<T>(data: string): T | null {
  try {
    return JSON.parse(data) as T;
  } catch {
    return null;
  }
}
