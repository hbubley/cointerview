import type { CompanyDocumentView } from '../types.js';

/** A company's prep documents as one text block, capped so a long packet can't crowd out everything else. */
export function documentsText(c: { documents?: CompanyDocumentView[] }, maxChars = 30_000): string {
  const text = (c.documents ?? []).map((d) => `### ${d.name}\n${d.text}`).join('\n\n');
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n[…documents truncated…]` : text;
}
