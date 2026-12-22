import type { ReactNode } from "react";

function Svg({ size = 18, width = 1.8, children }: { size?: number; width?: number; children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

type P = { size?: number };

export const TerminalIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 17l6-5-6-5" />
    <path d="M12 19h8" />
  </Svg>
);

export const ClockIcon = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 8v4l3 2" />
  </Svg>
);

export const BoxIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="7" width="18" height="12" rx="2" />
    <path d="M7 7V5h10v2" />
  </Svg>
);

export const ServerIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="4" width="18" height="7" rx="1.5" />
    <rect x="3" y="13" width="18" height="7" rx="1.5" />
  </Svg>
);

export const UserIcon = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" />
  </Svg>
);

export const LockIcon = ({ size = 16 }: P) => (
  <Svg size={size}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 018 0v3" />
  </Svg>
);

export const LogoutIcon = ({ size = 16 }: P) => (
  <Svg size={size}>
    <path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3" />
    <path d="M10 16l-4-4 4-4" />
    <path d="M6 12h10" />
  </Svg>
);

export const RefreshIcon = ({ size = 15 }: P) => (
  <Svg size={size} width={2}>
    <path d="M20 11a8 8 0 10-2.3 5.7" />
    <path d="M20 5v6h-6" />
  </Svg>
);

export const SearchIcon = ({ size = 15 }: P) => (
  <Svg size={size} width={2}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4 4" />
  </Svg>
);

export const ExpandIcon = ({ size = 16 }: P) => (
  <Svg size={size}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </Svg>
);

export const CollapseIcon = ({ size = 16 }: P) => (
  <Svg size={size}>
    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
  </Svg>
);

export const CloseIcon = ({ size = 16 }: P) => (
  <Svg size={size} width={2}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);

export const AlertIcon = ({ size = 15 }: P) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v5" />
    <path d="M12 16.5v.01" />
  </Svg>
);
