import { describe, expect, it } from 'vitest';
import { extractSseEvents } from './daily-report-control';

describe('extractSseEvents', () => {
  it('keeps an incomplete frame for the next network chunk', () => {
    const parsed = extractSseEvents(
      'event: progress\ndata: {"step":"collecting"}\n\nevent: complete\ndata: {"articleId":',
    );

    expect(parsed.events).toEqual([
      { event: 'progress', data: '{"step":"collecting"}' },
    ]);
    expect(parsed.rest).toBe('event: complete\ndata: {"articleId":');
  });

  it('parses CRLF and multiline data frames', () => {
    expect(extractSseEvents('event: fail\r\ndata: {"message":\r\ndata: "bad"}\r\n\r\n')).toEqual({
      events: [{ event: 'fail', data: '{"message":\n"bad"}' }],
      rest: '',
    });
  });
});
