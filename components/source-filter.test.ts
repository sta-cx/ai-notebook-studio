import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { filterSourceOptions, SourceFilter } from './source-filter';

const options = [
  { source: 'OpenAI News', count: 41 },
  { source: 'Google AI Blog', count: 21 },
];

describe('SourceFilter', () => {
  it('filters options locally without case sensitivity', () => {
    expect(filterSourceOptions(options, 'openai')).toEqual([options[0]]);
    expect(filterSourceOptions(options, '  AI blog ')).toEqual([options[1]]);
  });

  it('renders the selected source and accessible combobox metadata', () => {
    const html = renderToStaticMarkup(
      createElement(SourceFilter, {
        value: 'OpenAI News',
        options,
        onChange: () => {},
      }),
    );
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-label="来源"');
    expect(html).toContain('OpenAI News');
    expect(html).toContain('41');
  });

  it('renders all sources when no source is selected', () => {
    const html = renderToStaticMarkup(
      createElement(SourceFilter, { value: '', options, onChange: () => {} }),
    );
    expect(html).toContain('全部来源');
  });
});
