// Stroke icons drawn to match the design mockup. All are decorative
// (aria-hidden): the control that holds one carries the label.
const base = {
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
}

export const FlagIcon = () => (
  <svg {...base}><path d="M6 21V3" /><path d="M6 4h11l-2.5 4L17 12H6" fill="currentColor" /></svg>
)
export const SparkleIcon = ({ size = 24 }: { size?: number }) => (
  <svg {...base} width={size} height={size}>
    <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" fill="currentColor" />
    <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" fill="currentColor" />
  </svg>
)
export const CardIcon = () => (
  <svg {...base}><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M3 10h18" /><path d="M3 15h18" /><path d="M9 4v16" /></svg>
)
export const BagIcon = () => (
  <svg {...base}><path d="M9 7V3" /><path d="M12 7V2" /><path d="M15 7V4" /><rect x="6" y="7" width="12" height="14" rx="4" /><path d="M6 12h12" /></svg>
)
export const ChevronLeft = ({ size = 20 }: { size?: number }) => (
  <svg {...base} width={size} height={size} strokeWidth={2.5}><path d="M15 18l-6-6 6-6" /></svg>
)
export const ChevronRight = ({ size = 20 }: { size?: number }) => (
  <svg {...base} width={size} height={size} strokeWidth={2.5}><path d="M9 18l6-6-6-6" /></svg>
)
export const PinIcon = () => (
  <svg {...base}><path d="M12 21s-6-5.3-6-11a6 6 0 1 1 12 0c0 5.7-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></svg>
)
export const PencilIcon = () => (
  <svg {...base}><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>
)
export const CloseIcon = ({ size = 16 }: { size?: number }) => (
  <svg {...base} width={size} height={size} strokeWidth={2.5}><path d="M6 6l12 12M18 6L6 18" /></svg>
)
export const GpsIcon = ({ size = 16 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
)
export const SpeakerIcon = ({ size = 20 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" /><path d="M16.5 8.5a5 5 0 0 1 0 7" /><path d="M19 6a8.5 8.5 0 0 1 0 12" /></svg>
)
export const StopIcon = ({ size = 20 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>
)
