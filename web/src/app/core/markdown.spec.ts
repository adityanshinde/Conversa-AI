import { describe, expect, it } from 'vitest';
import { renderSafeMarkdown } from './markdown';

describe('renderSafeMarkdown', () => {
  it('renders safe markdown', () => {
    const html = renderSafeMarkdown('**Thanks** — [status page](https://example.com/status)');

    expect(html).toContain('<strong>Thanks</strong>');
    expect(html).toContain('href="https://example.com/status"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it('cannot execute a script tag from model output', () => {
    const html = renderSafeMarkdown('<script>window.__pwned = true</script>Normal text');
    const container = document.createElement('div');
    container.innerHTML = html;

    expect(html).not.toContain('<script');
    expect(container.querySelector('script')).toBeNull();
    expect((window as unknown as Record<string, unknown>)['__pwned']).toBeUndefined();
  });

  it('strips image handlers and raw HTML images', () => {
    const html = renderSafeMarkdown('<img src=x onerror="window.__pwned = true">');

    const container = document.createElement('div');
    container.innerHTML = html;

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[onerror]')).toBeNull();
  });

  it('blocks javascript: links', () => {
    const html = renderSafeMarkdown('[click me](javascript:alert(1))');

    expect(html).not.toContain('javascript:');
    expect(html).toContain('click me');
  });
});
