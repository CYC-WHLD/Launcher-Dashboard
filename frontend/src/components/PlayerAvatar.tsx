import { useEffect, useState } from 'react'
import { User } from 'lucide-react'
import { getBedrockSkinTexture } from '../api/client'

interface PlayerAvatarProps {
  name: string
  uuid: string
  platform: 'Java' | 'Bedrock' | 'Unknown'
  size?: 'sm' | 'lg'
}

export function PlayerAvatar(props: PlayerAvatarProps) {
  return <PlayerAvatarImage key={`${props.uuid}:${props.platform}:${props.name}`} {...props} />
}

function PlayerAvatarImage({ name, uuid, platform, size = 'sm' }: PlayerAvatarProps) {
  const [texture, setTexture] = useState<string | null>(null)
  const [failedIdentifiers, setFailedIdentifiers] = useState<string[]>([])
  const px = size === 'lg' ? 56 : 28
  useEffect(() => {
    if (platform !== 'Bedrock') return
    const controller = new AbortController()
    void getBedrockSkinTexture(uuid, controller.signal).then((result) => {
      if (!controller.signal.aborted) setTexture(result)
    })
    return () => controller.abort()
  }, [platform, uuid])

  const identifier = platform === 'Java' && /^[0-9a-f-]{36}$/i.test(uuid)
    ? uuid : platform === 'Bedrock' ? texture ?? 'MHF_Alex' : null
  const imageIdentifier = platform === 'Bedrock' && identifier && failedIdentifiers.includes(identifier)
    ? 'MHF_Alex' : identifier
  const large = size === 'lg' ? ' mc-player-avatar-lg' : ''
  if (!imageIdentifier || failedIdentifiers.includes(imageIdentifier)) {
    return <span className={`mc-player-avatar-fallback${large}`} aria-hidden="true" title={name}>
      <User className="mc-avatar-fallback-icon" viewBox="1 1 22 22" strokeWidth={2} />
    </span>
  }
  return <img src={`https://mc-heads.net/avatar/${encodeURIComponent(imageIdentifier)}/${px}`}
    alt={`${name} 的頭像`} width={px} height={px} loading="lazy"
    className={`mc-player-avatar${large}`} onError={() => setFailedIdentifiers((previous) => [...previous, imageIdentifier])} />
}
