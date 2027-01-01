import type { RoleLevel } from '../types/dashboard'

const roleCharacters: Record<RoleLevel, string> = {
  tian: '天',
  di: '地',
  xuan: '玄',
  huang: '黃',
}

export function RoleBadge({ role }: { role: RoleLevel }) {
  return <span className="mc-role-badge" data-role={role} aria-label={`${roleCharacters[role]}級`}>
    {roleCharacters[role]}
  </span>
}
