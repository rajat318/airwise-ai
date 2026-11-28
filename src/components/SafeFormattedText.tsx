import type { ReactNode } from 'react';

function renderInlineBold(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#111c17]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

interface SafeFormattedTextProps {
  text: string;
}

export function SafeFormattedText({ text }: SafeFormattedTextProps) {
  const lines = text.split('\n');
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`${keyPrefix}-ul`} className="list-disc pl-5 space-y-1 text-sm leading-relaxed">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInlineBold(item)}</li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`b-${idx}`);
      return;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
    const numberedMatch = line.match(/^\d+[.)]\s+(.*)$/);
    if (bulletMatch || numberedMatch) {
      listItems.push((bulletMatch?.[1] ?? numberedMatch?.[1]) || '');
      return;
    }

    flushList(`b-${idx}`);

    const headingMatch = line.match(/^#{1,3}\s+(.*)$/);
    if (headingMatch) {
      blocks.push(
        <h4 key={`h-${idx}`} className="text-sm font-semibold text-[#143D2B] pt-1">
          {renderInlineBold(headingMatch[1])}
        </h4>
      );
      return;
    }

    blocks.push(
      <p key={`p-${idx}`} className="text-sm leading-relaxed">
        {renderInlineBold(line)}
      </p>
    );
  });

  flushList('end');

  return <div className="space-y-2">{blocks}</div>;
}
