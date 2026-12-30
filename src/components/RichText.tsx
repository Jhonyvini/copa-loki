import React from 'react';

const URL_REGEX = /(https?:\/\/[^\s]+)/g;

export const RichText: React.FC<{ text: string; className?: string }> = ({ text, className = '' }) => {
  if (!text) return null;
  const lines = text.split('\n');
  return (
    <div className={`space-y-1.5 text-sm leading-relaxed text-zinc-200 ${className}`}>
      {lines.map((line, idx) => {
        if (!line.trim()) return <div key={idx} className="h-1" />;
        const parts = line.split(URL_REGEX);
        return (
          <p key={idx} className="break-words">
            {parts.map((part, pIdx) =>
              (part.startsWith('http://') || part.startsWith('https://')) ? (
                <a
                  key={pIdx}
                  href={part}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-loki-400 underline decoration-loki-500/60 underline-offset-2 hover:text-loki-300"
                >
                  {part}
                </a>
              ) : (
                <React.Fragment key={pIdx}>{part}</React.Fragment>
              )
            )}
          </p>
        );
      })}
    </div>
  );
};
