/**
 * Just enough markdown for Claude's briefs and highlights: "## " headings, "- " / "* " / "1. " bullets,
 * **bold** and paragraphs. Rendered as React elements (no HTML injection).
 */
export default function Markdown({ text, className = '' }) {
  const blocks = [];
  let list = null;
  const flush = () => {
    if (list) blocks.push(list);
    list = null;
  };

  String(text || '')
    .split('\n')
    .forEach((raw, i) => {
      const line = raw.trimEnd();
      const heading = line.match(/^#{1,4}\s+(.*)/);
      const bullet = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
      if (heading) {
        flush();
        blocks.push(<h4 key={i} className="mt-3 mb-1 text-[13px] first:mt-0">{inline(heading[1])}</h4>);
      } else if (bullet) {
        if (!list) list = { key: i, items: [] };
        list.items.push(<li key={i}>{inline(bullet[1])}</li>);
      } else if (line.trim()) {
        flush();
        blocks.push(<p key={i} className="my-1">{inline(line)}</p>);
      } else {
        flush();
      }
    });
  flush();

  return (
    <div className={`leading-normal ${className}`}>
      {blocks.map((b) => (b.items ? <ul key={b.key} className="my-1 flex list-disc flex-col gap-1 pl-4.5">{b.items}</ul> : b))}
    </div>
  );
}

function inline(s) {
  return s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
  );
}
