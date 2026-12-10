import React from 'react';

export function BrandMark({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" role="img" aria-label="ocproxy">
      <rect width="24" height="24" rx="5" fill="currentColor" />
      <path fill="var(--bg)" fillRule="evenodd" d="M16 6H8v12h8V6zm4 16H4V2h16v20z" />
    </svg>
  );
}
