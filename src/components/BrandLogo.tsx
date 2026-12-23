import React from 'react';

interface BrandLogoProps {
  showWordmark?: boolean;
  size?: 'sm' | 'md';
  inverted?: boolean;
  className?: string;
}

export function BrandLogo({ showWordmark = true, size = 'md', inverted = false, className = '' }: BrandLogoProps) {
  const dim = size === 'sm' ? 'w-7 h-7' : 'w-8 h-8';
  const textCls = inverted
    ? 'text-[#F3FBE6]'
    : 'text-[#1B3B1A] dark:text-[#F3FBE6]';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        className={`${dim} shrink-0`}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect width="32" height="32" rx="8" fill={inverted ? '#C7E9A5' : '#2E5D2C'} />
        <path
          d="M9 8V24M9 16H20M20 8V15"
          stroke={inverted ? '#1B3B1A' : '#FFFFFF'}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M17.5 21L20.5 24L26 17.5"
          stroke={inverted ? '#2E5D2C' : '#C7E9A5'}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {showWordmark && (
        <span className={`font-semibold tracking-tight text-lg leading-none ${textCls}`}>
          HaroFree
        </span>
      )}
    </span>
  );
}
