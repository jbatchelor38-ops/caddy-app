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

export const FlagIcon = ({ size = 24 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><path d="M6 21V3" /><path d="M6 4h11l-2.5 4L17 12H6" fill="currentColor" /></svg>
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
export const CheckIcon = ({ size = 20 }: { size?: number }) => (
  <svg {...base} width={size} height={size} strokeWidth={3}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
)
export const ChevronLeft = ({ size = 20 }: { size?: number }) => (
  <svg {...base} width={size} height={size} strokeWidth={2.5}><path d="M15 18l-6-6 6-6" /></svg>
)
export const ChevronRight = ({ size = 20 }: { size?: number }) => (
  <svg {...base} width={size} height={size} strokeWidth={2.5}><path d="M9 18l6-6-6-6" /></svg>
)
export const ChevronDown = ({ size = 20, className }: { size?: number; className?: string }) => (
  <svg {...base} width={size} height={size} strokeWidth={2.5} className={className}><path d="M6 9l6 6 6-6" /></svg>
)
export const ChevronUp = ({ size = 20, className }: { size?: number; className?: string }) => (
  <svg {...base} width={size} height={size} strokeWidth={2.5} className={className}><path d="M6 15l6-6 6 6" /></svg>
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
export const NoteIcon = ({ size = 18 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><path d="M5 4h10l4 4v12H5z" /><path d="M15 4v4h4" /><path d="M8 12h8M8 16h5" /></svg>
)
export const ShareIcon = ({ size = 18 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><path d="M12 3v12" /><path d="M8 7l4-4 4 4" /><path d="M6 11H5v9h14v-9h-1" /></svg>
)
export const PeopleIcon = ({ size = 18 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5" /><circle cx="17" cy="9" r="2.4" /><path d="M16.5 14.6c2.4.2 4 1.9 4.5 4.4" /></svg>
)
export const MicIcon = ({ size = 22 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0" /><path d="M12 17.5V21" /></svg>
)
export const BallIcon = ({ size = 22 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><circle cx="12" cy="10" r="6.5" fill="currentColor" /><path d="M12 16.5V21M9 21h6" /></svg>
)
export const PlayIcon = ({ size = 16 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><path d="M7 4.5v15l12-7.5z" fill="currentColor" /></svg>
)
export const TabsIcon = ({ size = 20 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" /></svg>
)
export const StarIcon = ({ size = 18, filled = false }: { size?: number; filled?: boolean }) => (
  <svg {...base} width={size} height={size}><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" fill={filled ? 'currentColor' : 'none'} /></svg>
)
/** Points the way the wind is blowing on screen: 0 is up. */
export const WindArrow = ({ deg, size = 16 }: { deg: number; size?: number }) => (
  <svg {...base} width={size} height={size} strokeWidth={2.5} style={{ transform: `rotate(${Math.round(deg)}deg)` }}><path d="M12 20V4" /><path d="M6 10l6-6 6 6" /></svg>
)
/** A big "150", for the yardage in place of the map. */
export const BigNumbersIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 26 26" fill="currentColor" aria-hidden="true"><text x="13" y="17.5" textAnchor="middle" fontSize="13" fontWeight="800" letterSpacing="-0.6" fontFamily="ui-rounded, -apple-system, system-ui, sans-serif">150</text></svg>
)
