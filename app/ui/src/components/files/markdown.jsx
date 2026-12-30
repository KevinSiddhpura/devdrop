import { useMemo, useRef } from 'react';
import MarkdownIt from 'markdown-it';
import { selectText, useAll } from '@/lib/keys';

// HTML in the text is shown as it's written, so a file from somebody else can't put anything into the page.
const md = new MarkdownIt({ html: false, linkify: true });
const usual = md.renderer.rules.link_open ?? ((tokens, i, options, _, self) => self.renderToken(tokens, i, options));
md.renderer.rules.link_open = (tokens, i, ...rest) => { tokens[i].attrSet('target', '_blank'); tokens[i].attrSet('rel', 'noreferrer'); return usual(tokens, i, ...rest); };
md.validateLink = (url) => /^(https?:|mailto:)/i.test(url.trim());
// Pictures from elsewhere aren't loaded, because that would tell their server that you're reading this.
md.renderer.rules.image = (tokens, i) => `<em>[Picture: ${md.utils.escapeHtml(tokens[i].content || 'without a description')}]</em>`;

export function Markdown({ text }) {
  const html = useMemo(() => md.render(text), [text]);
  const box = useRef(null);
  useAll(box, () => selectText(box.current));
  return <article ref={box} className="prose-view p-6" dangerouslySetInnerHTML={{ __html: html }} />;
}
