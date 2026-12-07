import React from 'react';

interface SilentLogoProps {
  size?: number;
  showText?: boolean;
  subtitle?: boolean;
  className?: string;
}

export const SilentLogo: React.FC<SilentLogoProps> = ({
  size = 38,
  showText = true,
  subtitle = false,
  className = '',
}) => {
  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="SILENT VPN Shield Logo"
        className="shrink-0 drop-shadow-[0_0_12px_rgba(0,255,136,0.28)]"
      >
        <defs>
          <linearGradient id="silentShieldGrad" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0f2d21" />
            <stop offset="100%" stopColor="#050b08" />
          </linearGradient>
          <linearGradient id="silentBorderGrad" x1="10" y1="6" x2="54" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#00ff88" />
            <stop offset="55%" stopColor="#10b981" />
            <stop offset="100%" stopColor="#047857" />
          </linearGradient>
        </defs>

        {/* Outer Cybersecurity Shield */}
        <path
          d="M32 4L54 12.5V29.5C54 44.2 44.5 55.2 32 60C19.5 55.2 10 44.2 10 29.5V12.5L32 4Z"
          fill="url(#silentShieldGrad)"
          stroke="url(#silentBorderGrad)"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />

        {/* Inner Technical Perimeter */}
        <path
          d="M32 9.5L48.5 16V29.2C48.5 40.9 41.3 49.7 32 54C22.7 49.7 15.5 40.9 15.5 29.2V16L32 9.5Z"
          stroke="#00ff88"
          strokeOpacity="0.22"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />

        {/* Muted Waveform / Encrypted Tunnel Core */}
        <path
          d="M22 32H26.5L29.5 24L34.5 40L37.5 32H42"
          stroke="#00ff88"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Silent Slash / Key Lock Accent */}
        <circle cx="32" cy="18.5" r="2.2" fill="#00ff88" />
      </svg>

      {showText && (
        <div className="flex flex-col leading-none">
          <span className="text-lg font-extrabold tracking-[0.14em] text-white">
            SILENT <span className="text-[#00ff88]">VPN</span>
          </span>
          {subtitle && (
            <span className="mt-1 text-[10px] font-medium tracking-[0.18em] text-emerald-400/80 uppercase">
              Stay Private. Stay Silent.
            </span>
          )}
        </div>
      )}
    </div>
  );
};
