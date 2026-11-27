interface VeilAuditLogoProps {
  className?: string;
}

/**
 * Bespoke VeilAudit geometric emblem: an architectural layered V-prism & translucent
 * emerald veil representing on-device privacy shielding cloud intelligence.
 */
export function VeilAuditLogo({ className = 'w-8 h-8' }: VeilAuditLogoProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="va-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#111C33" />
          <stop offset="100%" stopColor="#050A15" />
        </linearGradient>
        <linearGradient id="va-veil" x1="28" y1="16" x2="50" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
        <linearGradient id="va-glass" x1="16" y1="18" x2="36" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#CBD5E1" />
        </linearGradient>
      </defs>

      {/* Precision obsidian tile */}
      <rect x="1" y="1" width="62" height="62" rx="15" fill="url(#va-bg)" stroke="#1E293B" strokeWidth="1.5" />

      {/* Subtle architectural shield contour */}
      <path
        d="M32 11.5L47.5 17.5V29.5C47.5 39.2 41 47.4 32 51C23 47.4 16.5 39.2 16.5 29.5V17.5L32 11.5Z"
        stroke="#FFFFFF"
        strokeOpacity="0.12"
        strokeWidth="1.25"
      />

      {/* Left crisp ivory arm of the V (Raw Document) */}
      <path
        d="M17.5 20.5H25.2L33.4 38.6L29.6 46.2L17.5 20.5Z"
        fill="url(#va-glass)"
      />

      {/* Right translucent emerald Privacy Veil intersecting the V */}
      <path
        d="M38.8 20.5H46.5L33.4 46.2H29.6L38.8 20.5Z"
        fill="url(#va-veil)"
      />

      {/* Fine specular highlight ridge at the veil fold */}
      <path
        d="M38.8 20.5L31.5 35.2"
        stroke="#A7F3D0"
        strokeOpacity="0.65"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
