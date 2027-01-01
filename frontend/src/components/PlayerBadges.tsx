import { Box, UserRound } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { PlayerInfo } from '../types/dashboard'

export function PlayerBadges({ platform, isOp }: { platform: PlayerInfo['platform']; isOp: boolean }) {
  const [tooltip, setTooltip] = useState<{ x: number; y: number } | null>(null)
  const showTooltip = (element: HTMLElement) => {
    const rect = element.getBoundingClientRect()
    setTooltip({ x: Math.max(36, Math.min(window.innerWidth - 36, rect.left + rect.width / 2)), y: rect.top })
  }
  return (
    <>
      <span className="mc-platform-badge" aria-label={platform} tabIndex={0}
        onMouseEnter={(e) => showTooltip(e.currentTarget)} onMouseLeave={() => setTooltip(null)}
        onFocus={(e) => showTooltip(e.currentTarget)} onBlur={() => setTooltip(null)}>
        {platform === 'Unknown' ? <Box size={28} viewBox="1 1 22 22" className="mc-unknown-block" aria-hidden="true" /> : (
          <img className="mc-block-icon" src={platform === 'Java' ? '/blocks/grass-icon.png' : '/blocks/bedrock-icon.png'} alt="" width={28} height={28} />
        )}
      </span>
      {tooltip && createPortal(
        <span role="tooltip" className="mc-platform-tooltip" style={{ left: tooltip.x, top: tooltip.y }}>
          {platform === 'Java' ? 'JE' : platform === 'Bedrock' ? 'BE' : '未知平台'}
        </span>, document.body,
      )}
      {isOp && <OpBadge />}
    </>
  )
}

export function OpBadge() {
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const show = (element: HTMLElement) => {
    const rect = element.getBoundingClientRect()
    setPosition({ x: Math.max(36, Math.min(window.innerWidth - 36, rect.left + rect.width / 2)), y: rect.top })
  }
  return <>
    <span className="mc-op-icon" aria-label="OP" tabIndex={0}
      onMouseEnter={(e) => show(e.currentTarget)} onMouseLeave={() => setPosition(null)}
      onFocus={(e) => show(e.currentTarget)} onBlur={() => setPosition(null)}>
      <UserRound size={18} aria-hidden="true" />
    </span>
    {position && createPortal(
      <span role="tooltip" className="mc-platform-tooltip" style={{ left: position.x, top: position.y }}>OP</span>,
      document.body,
    )}
  </>
}
