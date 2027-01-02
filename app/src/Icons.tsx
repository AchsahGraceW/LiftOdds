import type { ReactNode } from 'react'

// Our own icons, drawn on a 64 x 64 grid: thick strokes and solid shapes, so they read at arm's
// length. Every icon sits beside words, so all are hidden from screen readers.
const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const clock = (hand: string) => (
  <g {...line}>
    <circle cx="32" cy="32" r="24" />
    <path d={hand} />
  </g>
)

const SHAPES = {
  lift: (
    <>
      <rect x="10" y="6" width="44" height="52" rx="7" fill="currentColor" />
      <path d="M32 14v36" stroke="var(--icon-hole)" strokeWidth="4" />
      <path d="M21 26l-5 7h10zM43 38l-5-7h10z" fill="var(--icon-hole)" stroke="var(--icon-hole)" strokeWidth="2" strokeLinejoin="round" />
    </>
  ),
  liftOut: (
    <>
      <rect x="10" y="6" width="44" height="52" rx="7" fill="currentColor" />
      <path d="M22 22l20 20M42 22L22 42" stroke="var(--icon-hole)" strokeWidth="7" strokeLinecap="round" />
    </>
  ),
  trip: (
    <g {...line}>
      <circle cx="14" cy="50" r="7" fill="currentColor" stroke="none" />
      <path d="M22 50h19a10 10 0 0 0 0-20H24a10 10 0 0 1 0-20h6" />
      <path d="M36 2l14 8-14 9z" fill="currentColor" strokeWidth="3" />
    </g>
  ),
  replay: (
    <g {...line}>
      <path d="M12 20a24 24 0 1 1-3 17" />
      <path d="M10 6v15h15" />
      <path d="M33 20v14l9 6" />
    </g>
  ),
  score: (
    <g {...line}>
      <circle cx="32" cy="32" r="25" />
      <circle cx="32" cy="32" r="13" />
      <circle cx="32" cy="32" r="4" fill="currentColor" stroke="none" />
    </g>
  ),
  check: <path {...line} strokeWidth={10} d="M10 34l15 15 29-33" />,
  go: <path {...line} strokeWidth={9} d="M8 32h44M35 13l19 19-19 19" />,
  wait: <path d="M15 9h12v46H15zM37 9h12v46H37z" fill="currentColor" />,
  close: <path {...line} strokeWidth={8} d="M8 25c8-10 16-10 24 0s16 10 24 0M8 45c8-10 16-10 24 0s16 10 24 0" />,
  detour: (
    <g {...line} strokeWidth={7}>
      <path d="M16 58V36a12 12 0 0 1 12-12h22" />
      <path d="M38 9l15 15-15 15" />
    </g>
  ),
  info: (
    <g {...line} strokeWidth={6}>
      <circle cx="32" cy="32" r="25" />
      <path d="M32 30v16M32 18v1" strokeWidth={7} />
    </g>
  ),
  warn: (
    <>
      <path d="M32 7L60 56H4z" fill="currentColor" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" />
      <path d="M32 25v14M32 48v.5" stroke="var(--icon-hole)" strokeWidth="6" strokeLinecap="round" />
    </>
  ),
  now: <path d="M36 4L12 36h17l-3 24 26-34H34z" fill="currentColor" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />,
  hour1: clock('M32 16v16l8-12'),
  hour3: clock('M32 16v16h13'),
  hour6: clock('M32 16v30'),
  tomorrow: (
    <g {...line}>
      <circle cx="32" cy="36" r="11" fill="currentColor" />
      <path d="M32 8v6M10 36H6M58 36h-4M16 20l-3-3M48 20l3-3M8 56h48" />
    </g>
  ),
  oneWay: <path {...line} strokeWidth={7} d="M10 32h42M38 17l15 15-15 15M10 20v24" />,
  back: <path {...line} strokeWidth={7} d="M24 10L10 24l14 14M12 24h26a14 14 0 0 1 0 28H18" />,
  street: (
    <g {...line}>
      <path d="M6 56h52" />
      <path d="M12 56V24h16v32M36 56V10h16v46" />
      <path d="M20 34v1M20 45v1M44 21v1M44 32v1M44 43v1" />
    </g>
  ),
  mezzanine: <path {...line} strokeWidth={6} d="M6 54h14V40h14V26h14V12h10" />,
  platform: (
    <>
      <rect x="12" y="6" width="40" height="42" rx="10" fill="currentColor" />
      <rect x="19" y="15" width="26" height="13" rx="3" fill="var(--icon-hole)" />
      <circle cx="22" cy="38" r="3.5" fill="var(--icon-hole)" />
      <circle cx="42" cy="38" r="3.5" fill="var(--icon-hole)" />
      <path {...line} d="M20 50l-7 9M44 50l7 9" />
    </>
  ),
  none: (
    <g {...line} strokeWidth={6}>
      <circle cx="32" cy="32" r="25" />
      <path d="M15 15l34 34" />
    </g>
  ),
  sign: (
    <>
      <rect x="5" y="8" width="54" height="34" rx="6" fill="currentColor" />
      <path d="M15 20h34M15 30h20" stroke="var(--icon-hole)" strokeWidth="5" strokeLinecap="round" />
      <path {...line} d="M32 42v16M20 58h24" />
    </>
  ),
  calendar: (
    <>
      <rect x="7" y="11" width="50" height="46" rx="7" fill="currentColor" />
      <path d="M15 27h34" stroke="var(--icon-hole)" strokeWidth="4" />
      <path {...line} d="M20 6v9M44 6v9" />
      <path d="M19 38h6M29 38h6M39 38h6M19 47h6M29 47h6" stroke="var(--icon-hole)" strokeWidth="5" />
    </>
  ),
  wrench: (
    <path
      d="M56 17a15 15 0 0 1-20 18L19 54a6.500 6.500 0 0 1-9-9l19-17A15 15 0 0 1 47 8l-9 9 1 8 8 1z"
      fill="currentColor" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"
    />
  ),
  forecast: (
    <>
      <path {...line} d="M8 46h48M14 46a18 18 0 0 1 36 0" />
      <path {...line} d="M32 6v8M8 22l6 5M56 22l-6 5" />
      <path {...line} d="M18 57h28" />
      <circle cx="32" cy="46" r="6" fill="currentColor" />
    </>
  ),
  talk: (
    <>
      <path d="M12 8h40a7 7 0 0 1 7 7v24a7 7 0 0 1-7 7H32L18 58V46h-6a7 7 0 0 1-7-7V15a7 7 0 0 1 7-7z" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M17 21h30M17 33h19" stroke="var(--icon-hole)" strokeWidth="5" strokeLinecap="round" />
    </>
  ),
  map: <path {...line} d="M6 16l17-7 18 7 17-7v39l-17 7-18-7-17 7zM23 9v39M41 16v39" />,
  share: <path {...line} d="M32 40V8M20 19L32 7l12 12M14 32v22h36V32" />,
  station: (
    <>
      <path {...line} d="M6 58h52M12 58V24M52 58V24" />
      <path d="M4 24L32 6l28 18z" fill="currentColor" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
      <rect x="22" y="32" width="20" height="26" rx="3" fill="currentColor" />
    </>
  ),
  star: <path d="M32 5l8 18 19 2-14 13 4 19-17-10-17 10 4-19L5 25l19-2z" fill="none" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" />,
  starOn: <path d="M32 5l8 18 19 2-14 13 4 19-17-10-17 10 4-19L5 25l19-2z" fill="currentColor" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" />,
  play: <path d="M18 10l34 22-34 22z" fill="currentColor" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" />,
  plus: <path {...line} strokeWidth={8} d="M32 12v40M12 32h40" />,
  remove: <path {...line} strokeWidth={7} d="M16 16l32 32M48 16L16 48" />,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof SHAPES

export function Icon({ name, size = 'm' }: { name: IconName; size?: 's' | 'm' | 'l' | 'xl' }) {
  return (
    <svg className={`icon icon-${size}`} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      {SHAPES[name]}
    </svg>
  )
}

/** The picture on the home page: a lift whose doors open, beside the sign everyone meets. */
export function LiftScene() {
  return (
    <svg className="scene" viewBox="0 0 440 400" aria-hidden="true" focusable="false">
      <path d="M0 364h440" stroke="#111" strokeWidth="6" />
      <rect x="96" y="24" width="236" height="340" rx="10" fill="#111" />
      <rect x="150" y="40" width="128" height="38" rx="6" fill="#2b2b2b" />
      <path className="lamp" d="M190 68l12-18 12 18z" fill="#ffc21a" />
      <path d="M226 50l12 18 12-18z" fill="#6b6b6b" />
      <rect x="116" y="92" width="196" height="272" fill="#fff6da" />
      <path d="M116 318h196v46H116z" fill="#d9c489" />
      <path d="M128 250h172" stroke="#111" strokeWidth="6" />
      {/* A rider, already inside: the lift did come back. */}
      <g fill="none" stroke="#111" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="207" cy="318" r="33" />
        <path d="M204 222v58h38l14 50h14" />
        <path d="M205 246h32" />
      </g>
      <circle cx="203" cy="194" r="17" fill="#111" />
      <svg x="116" y="92" width="196" height="272" viewBox="0 0 196 272">
        <g className="door door-l">
          <path d="M0 0h98v272H0z" fill="#b9c0c7" />
          <path d="M97 0v272" stroke="#111" strokeWidth="3" />
          <path d="M14 20h12v232H14z" fill="#d5dade" />
        </g>
        <g className="door door-r">
          <path d="M98 0h98v272H98z" fill="#a9b1b9" />
          <path d="M99 0v272" stroke="#111" strokeWidth="3" />
          <path d="M112 20h12v232h-12z" fill="#c6ccd2" />
        </g>
      </svg>
      <rect x="350" y="190" width="34" height="66" rx="8" fill="#111" />
      <circle className="lamp" cx="367" cy="210" r="8" fill="#ffc21a" />
      <circle cx="367" cy="236" r="8" fill="#6b6b6b" />
      <g transform="rotate(-4 58 300)">
        <path d="M22 364l12-128h60l12 128z" fill="#c8321f" stroke="#111" strokeWidth="6" strokeLinejoin="round" />
        <text x="64" y="284" textAnchor="middle" fill="#fff" fontSize="27" fontWeight="800">OUT</text>
        <text x="64" y="312" textAnchor="middle" fill="#fff" fontSize="17" fontWeight="700">back</text>
        <text x="64" y="336" textAnchor="middle" fill="#fff" fontSize="21" fontWeight="800">9 PM</text>
      </g>
    </svg>
  )
}
