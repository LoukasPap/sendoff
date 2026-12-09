import { useTheme } from '../state/theme'

// Icons are the SVGs exported from Figma. Where the dark overview has its own export it
// is used; otherwise the light file already reads on both themes. `google` is Google's own
// logo and keeps its brand colors in both.
const icons = import.meta.glob('../assets/icons/*/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

const SIZES = {
  logo: 18,
  table: 16,
  sun: 18,
  moon: 18,
  plus: 16,
  'plus-large': 24,
  search: 16,
  info: 14,
  'sort-down': 13,
  'dot-applied': 5,
  'dot-interview': 5,
  'dot-offer': 5,
  'dot-rejected': 5,
  'dot-accepted': 5,
  'dot-negotiation': 5,
  pencil: 16,
  'plus-step': 16,
  'trash-step': 16,
  pointer: 13,
  check: 14,
  'chevron-down': 16,
  calendar: 14,
  'check-white': 16,
  'option-check': 14,
  briefcase: 25,
  'plus-small': 13,
  more: 16,
  archive: 16,
  trash: 16,
  google: 18,
  eye: 18,
  settings: 16,
  link: 16,
  external: 16,
  alert: 16,
  'eye-on': 16,
  'eye-off': 16,
  close: 14,
  sparkle: 16,
} as const

export type IconName = keyof typeof SIZES

interface IconProps {
  name: IconName
  className?: string
  /** Paint the glyph in the surrounding text color instead of the colors baked into the file. */
  tint?: boolean
}

export function Icon({ name, className, tint }: IconProps) {
  const { theme } = useTheme()
  const src = icons[`../assets/icons/${theme}/${name}.svg`] ?? icons[`../assets/icons/light/${name}.svg`]
  const size = SIZES[name]
  if (tint) {
    const mask = `url("${src}") center / contain no-repeat`
    return (
      <span
        aria-hidden="true"
        className={className}
        style={{ display: 'inline-block', flex: 'none', width: size, height: size, background: 'currentColor', mask, WebkitMask: mask }}
      />
    )
  }
  return <img src={src} width={size} height={size} alt="" aria-hidden="true" draggable={false} className={className} />
}
