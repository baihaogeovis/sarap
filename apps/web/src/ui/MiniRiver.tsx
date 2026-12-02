/** Decorative river thumbnail. Not a data layer and not an empty overlay shell. */
export function MiniRiver({ variant = 0 }: { variant?: number }) {
  const shift = (variant % 3) * 8;
  return (
    <svg className="mini-river" viewBox="0 0 160 96" aria-hidden>
      <rect width="160" height="96" fill="#E7F1EA" />
      <path d="M0 70h160v26H0z" fill="#F4F8F2" />
      <path d={`M-10 ${28 + shift} C 30 18, 50 48, 90 36 S 140 18, 180 40`} fill="none" stroke="#7EC4CE" strokeWidth="10" strokeLinecap="round" />
      <path d={`M-10 ${34 + shift} C 36 26, 58 54, 96 42 S 146 24, 180 46`} fill="none" stroke="#156E82" strokeWidth="5" strokeLinecap="round" />
      <circle cx="28" cy="22" r="10" fill="#F4E7C4" opacity="0.9" />
    </svg>
  );
}
