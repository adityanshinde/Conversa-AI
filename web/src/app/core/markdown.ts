import DOMPurify from 'dompurify';
import { Tokens, marked } from 'marked';

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const renderer = new marked.Renderer();

// Raw HTML in a model response is data, never markup. Escape it so it renders as text.
renderer.html = (token: Tokens.HTML | Tokens.Tag) => escapeHtml(token.text);
renderer.image = (token: Tokens.Image) => escapeHtml(token.text);
renderer.link = (token: Tokens.Link) => {
  const text = escapeHtml(token.text);
  const href = token.href ?? '';
  if (/^\s*javascript:/i.test(href)) {
    return text;
  }
  return `<a href="${escapeHtml(href)}" rel="noopener noreferrer nofollow">${text}</a>`;
};

marked.use({
  renderer,
  gfm: true,
  breaks: true,
});

const ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'em',
  'del',
  'ul',
  'ol',
  'li',
  'code',
  'pre',
  'blockquote',
  'a',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
];

export function renderSafeMarkdown(markdown: string): string {
  const raw = marked.parse(markdown, { async: false }) as string;
  return DOMPurify.sanitize(raw, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ['href', 'rel'],
    FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick'],
    ALLOW_DATA_ATTR: false,
  });
}
