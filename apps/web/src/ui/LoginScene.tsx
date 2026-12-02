export function LoginScene() {
  return (
    <svg className="login-bg" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#D5E8F4" />
          <stop offset="0.45" stopColor="#E7F2F6" />
          <stop offset="1" stopColor="#F3F7F1" />
        </linearGradient>
        <linearGradient id="river" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8FD0D8" />
          <stop offset="1" stopColor="#1A7A8C" />
        </linearGradient>
      </defs>
      <rect width="1440" height="900" fill="url(#sky)" />
      <ellipse cx="430" cy="120" rx="150" ry="150" fill="#F8F1D4" />
      <ellipse cx="430" cy="120" rx="92" ry="92" fill="#FBF6E4" />
      <path d="M0 250 C 180 210, 280 300, 460 260 S 760 180, 980 240 1280 200, 1440 250 V 430 H0 Z" fill="#E3EEF4" />
      <path d="M0 340 C 220 300, 360 390, 560 350 S 900 280, 1120 340 1320 300, 1440 360 V 520 H0 Z" fill="#E7F0E8" />
      <path d="M0 470 C 200 430, 340 520, 560 480 S 860 400, 1100 490 1320 450, 1440 510 V 900 H0 Z" fill="#F4F8F2" />
      <path d="M-40 500 C 180 450, 260 590, 460 540 S 720 450, 920 540 1180 660, 1500 540 V 900 H-40 Z" fill="url(#river)" opacity="0.95" />
      <path d="M-40 545 C 200 500, 280 630, 480 585 S 740 500, 940 585 1200 700, 1500 585" fill="none" stroke="#E7F7F8" strokeWidth="10" opacity="0.55" />
      <g stroke="#C5D6C4" strokeWidth="1" fill="none" opacity="0.85">
        {Array.from({ length: 5 }, (_, row) =>
          Array.from({ length: 6 }, (_, col) => (
            <rect key={`${row}-${col}`} x={70 + col * 36} y={560 + row * 28} width="28" height="22" rx="2" />
          )),
        )}
      </g>
      <g fill="#E7C9A4">
        <rect x="168" y="612" width="18" height="12" rx="2" transform="rotate(-8 168 612)" />
        <rect x="248" y="668" width="16" height="10" rx="2" />
        <rect x="430" y="700" width="22" height="12" rx="2" transform="rotate(6 430 700)" />
      </g>
      <path d="M980 430 C 1100 390, 1180 470, 1320 430 C 1280 520, 1160 560, 1040 520 C 1000 490, 980 460, 980 430 Z" fill="#8FD0D8" opacity="0.8" />
    </svg>
  );
}
