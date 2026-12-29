import React from 'react';

export const LokiLogo: React.FC<{ size?: 'sm' | 'md' | 'lg' }> = ({ size = 'md' }) => {
  const cls = size === 'sm' ? 'w-9 h-9' : size === 'lg' ? 'w-16 h-16' : 'w-11 h-11';
  return (
    <div className={`relative inline-flex items-center justify-center shrink-0 ${cls}`}>
      <div className="absolute inset-0 rounded-xl bg-loki-500/20 blur-md" />
      <svg viewBox="0 0 64 64" fill="none" className="relative w-full h-full" aria-label="Copa Loki">
        <defs>
          <linearGradient id="lkE" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#34D399" /><stop offset="55%" stopColor="#10B981" /><stop offset="100%" stopColor="#047857" />
          </linearGradient>
          <linearGradient id="lkG" x1="16" y1="10" x2="48" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE68A" /><stop offset="100%" stopColor="#D4AF37" />
          </linearGradient>
        </defs>
        <path d="M32 6L54 16V34C54 46.5 44.2 55.2 32 59C19.8 55.2 10 46.5 10 34V16L32 6Z" fill="#09120D" stroke="url(#lkE)" strokeWidth="2.5" />
        <path d="M22 28C16 24 14 16 18 11C21 15 23 19 27 22" stroke="url(#lkG)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M42 28C48 24 50 16 46 11C43 15 41 19 37 22" stroke="url(#lkG)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M32 19L41 33L32 47L23 33L32 19Z" fill="url(#lkE)" fillOpacity="0.22" stroke="url(#lkE)" strokeWidth="2" />
        <path d="M32 25V41M27 33H37" stroke="url(#lkG)" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </div>
  );
};
