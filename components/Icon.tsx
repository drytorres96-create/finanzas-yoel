/** Set de iconos propio: trazo 1.6, extremos redondos, caja de 24.
 *  Uno por concepto del dominio, para que nada se repita por comodidad. */

type P = { size?: number }

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none' as const,
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
})

/** Sobregiro: cuenta que se queda sin fondo */
export const IconDrain = ({ size = 15 }: P) => (
  <svg {...base(size)}>
    <path d="M3 7h18M5 7l1.4 11.2A2 2 0 0 0 8.4 20h7.2a2 2 0 0 0 2-1.8L19 7" />
    <path d="M9 13.5h6" />
  </svg>
)

/** Obligación con fecha */
export const IconClock = ({ size = 15 }: P) => (
  <svg {...base(size)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 1.8" />
  </svg>
)

/** Apartado / reserva */
export const IconVault = ({ size = 15 }: P) => (
  <svg {...base(size)}>
    <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
    <circle cx="10" cy="12" r="3.2" />
    <path d="M16 9.5v5" />
  </svg>
)

/** Utilización de tarjeta */
export const IconCard = ({ size = 15 }: P) => (
  <svg {...base(size)}>
    <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
    <path d="M2.5 10h19" />
    <path d="M6 14.5h3.5" />
  </svg>
)

/** Cola por confirmar */
export const IconQueue = ({ size = 15 }: P) => (
  <svg {...base(size)}>
    <path d="M4 7h11M4 12h11M4 17h7" />
    <path d="M17.5 15.5l1.8 1.8 3.2-3.6" />
  </svg>
)

export const IconCheck = ({ size = 14 }: P) => (
  <svg {...base(size)}>
    <path d="M4.5 12.5l4.5 4.5L19.5 6.5" />
  </svg>
)

export const IconSpark = ({ size = 13 }: P) => (
  <svg {...base(size)}>
    <path d="M12 3.5l1.9 5.3 5.3 1.9-5.3 1.9L12 18l-1.9-5.4-5.3-1.9 5.3-1.9z" />
  </svg>
)

export const ICONOS = {
  drain: IconDrain,
  clock: IconClock,
  vault: IconVault,
  card: IconCard,
  queue: IconQueue,
} as const

export type IconoClave = keyof typeof ICONOS
