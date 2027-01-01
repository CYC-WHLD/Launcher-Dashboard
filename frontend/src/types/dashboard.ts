export type ServerState =
  | 'stopped'
  | 'starting'
  | 'running'
  | 'counting_down'
  | 'stopping'
  | 'restarting'
  | 'crashed'
  | 'unknown'

export type NavTab =
  | 'overview'
  | 'players'
  | 'settings'
  | 'audit'

export type SettingsSubTab =
  | 'server_config'
  | 'properties'
  | 'schedules'
  | 'mods'
  | 'datapacks'
  | 'backups'

export interface ServerRuntimeConfig {
  rootDir: string
  javaPath: string
  serverJar: string
  minRamGb: number
  maxRamGb: number
  jvmArgs: string
  launchArgs?: string[]
}

export type ThemeMode = 'light' | 'dark'
export type FontScale = 'sm' | 'md' | 'lg'
export type RoleLevel = 'tian' | 'di' | 'xuan' | 'huang'

export interface ServerInfo {
  serverId: string
  displayName: string
  state: ServerState
  maintenanceMode: boolean
  cooldownUntilMs: number | null
  countdownUntilMs: number | null
  version: string
  bridgeConnected: boolean
}

export interface CoreUsage {
  index: number
  percent: number
  isHot: boolean
}

export interface Telemetry {
  available: boolean
  hostCpuPercent: number
  hostRamUsedGb: number
  hostRamTotalGb: number
  javaCpuPercent: number
  javaRamUsedGb: number
  javaRamAllocGb: number
  tps: number | null
  mspt: number | null
  serverTickCount?: number | null
  serverPingMs?: number | null
  cores: CoreUsage[]
  hostRamHistoryGb: number[]
  javaRamHistoryGb: number[]
  ramHistoryLabels: string[]
}

export interface PlayerInfo {
  roleLevel?: RoleLevel
  uuid: string
  name: string
  platform: 'Java' | 'Bedrock' | 'Unknown'
  version: string
  dimension: string
  coords: string
  pingMs: number | null
  online: boolean
  isOp: boolean
  isBanned: boolean
  banReason?: string
}

export interface ConsoleLine {
  id: string
  time: string
  level: 'INFO' | 'WARN' | 'ERROR' | 'CMD' | 'SYS'
  text: string
}

export interface ScheduleItem {
  id: string
  time: string
  action: 'stop' | 'start'
  enabled: boolean
  label: string
  countdownMinutes: number
}

export interface PropertyEntry {
  key: string
  value: string
  needsRestart: boolean
  criticalConnection?: boolean
  description?: string
}

export interface ModItem {
  id: string
  fileName: string
  name: string
  version: string
  loader: 'Fabric' | 'Forge' | 'NeoForge' | 'Unknown'
  sizeLabel: string
  enabled: boolean
  description: string
}

export interface DatapackItem {
  id: string
  name: string
  enabled: boolean
  requiresRestart: boolean
  reason: string
}

export interface BackupItem {
  id: string
  fileName: string
  format: 'zip' | 'tar.gz'
  sizeLabel: string
  createdAt: string
  daysAgo: number | null
  status: '成功' | '失敗'
  pinned: boolean
}

export interface AuditLogItem {
  id: string
  actor: string
  role: RoleLevel
  time: string
  action: string
  target: string
  result: '成功' | '失敗' | '已阻擋'
  source: string
}

export interface PanelLayout {
  perfSpan: 1 | 2
  perfOrder: number
  playersOrder: number
  consoleOrder: number
  consoleHeightPx: number
  perfHeightPx: number
  playersHeightPx: number
}
