import { PLATFORMS, type PlatformId } from '@shared/platforms'

interface Props {
  platform: PlatformId
  size?: number
  /** The site's own icon (data URL) when known. Falls back to a monogram tile. */
  icon?: string | null
}

export function PlatformIcon({ platform, size = 24, icon }: Props) {
  const def = PLATFORMS[platform]
  if (icon && icon.startsWith('data:image/')) {
    return (
      <span className="picon fav" style={{ width: size, height: size }}>
        <img src={icon} alt="" draggable={false} />
      </span>
    )
  }
  return (
    <span
      className="picon mono"
      style={{
        width: size,
        height: size,
        background: def.color,
        color: def.ink,
        fontSize: Math.max(8, Math.round(size * (def.monogram.length > 1 ? 0.36 : 0.46)))
      }}
      aria-hidden
    >
      {def.monogram}
    </span>
  )
}
