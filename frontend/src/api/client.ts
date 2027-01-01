/**
 * Centralized API transport layer (REST + future WebSocket / Tauri adapter).
 * Components should never call `fetch` directly.
 */

export interface BackendHealth {
  ok: boolean
  service: string
  local_only: boolean
}

export interface WorldProfile {
  name: string
  root: string
  jar: string
  launchArgs?: string[]
  javaPath?: string
  minRamGb?: number
  maxRamGb?: number
  jvmArgs?: string
  properties: [string, string][]
  mods: string[]
  datapacks: string[]
}

export type ServerLoader = 'vanilla' | 'fabric' | 'forge' | 'neoforge' | 'quilt'
export interface ServerVersionOption { game: string; loader: string }
export interface ServerCatalog {
  vanilla: ServerVersionOption[]
  fabric: ServerVersionOption[]
  forge: ServerVersionOption[]
  neoforge: ServerVersionOption[]
  quilt: ServerVersionOption[]
}
export interface CreateServerRequest {
  parentDir: string
  directoryName: string
  loader: ServerLoader
  gameVersion: string
  loaderVersion?: string
  javaPath?: string
  eulaAccepted: boolean
  minRamGb: number
  maxRamGb: number
  whitelistEnabled: boolean
  whitelistPlayers: string[]
  iconPngBase64?: string
}

export async function fetchServerCatalog(): Promise<ServerCatalog> {
  const response = await fetch('/api/server-catalog')
  if (!response.ok) throw new Error('無法取得核心版本清單')
  return response.json()
}

export async function createMinecraftServer(request: CreateServerRequest): Promise<string> {
  const response = await fetch('/api/servers/create', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
  })
  if (!response.ok) throw new Error(await response.text() || '建立伺服器失敗')
  const result = await response.json() as { root: string }
  return result.root.replace(/^\\\\\?\\/, '')
}

export async function renameServerProfile(serverId: string, newName: string): Promise<string> {
  const response = await fetch(`/api/servers/${encodeURIComponent(serverId)}/rename`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ newName }),
  })
  if (!response.ok) throw new Error(await response.text() || '伺服器改名失敗')
  const result = await response.json() as { root: string }
  return result.root
}

export async function startMinecraftServer(serverId: string, config: import('../types/dashboard').ServerRuntimeConfig): Promise<void> {
  const response = await fetch(`/api/servers/${encodeURIComponent(serverId)}/start`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config),
  })
  if (!response.ok) throw new Error(await response.text() || '啟動失敗')
}

export async function fetchMinecraftProcess(serverId: string): Promise<{ running: boolean; lines: { sequence: number; text: string }[] }> {
  const response = await fetch(`/api/servers/${encodeURIComponent(serverId)}/process`)
  if (!response.ok) throw new Error('無法讀取伺服器狀態')
  return response.json()
}

export async function fetchTelemetry(serverId: string): Promise<import('../types/dashboard').Telemetry> {
  const query = serverId ? `?server_id=${encodeURIComponent(serverId)}` : ''
  const response = await fetch(`/api/telemetry${query}`)
  if (!response.ok) throw new Error('無法取得效能資料')
  const result = await response.json() as import('../types/dashboard').Telemetry
  result.ramHistoryLabels = result.ramHistoryLabels.map((seconds) => new Date(Number(seconds) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }))
  return result
}

export async function refreshMinecraftPlayers(serverId: string): Promise<[string, string, boolean, string, string][]> {
  const response = await fetch(`/api/servers/${encodeURIComponent(serverId)}/players/refresh`, { method: 'POST' })
  if (!response.ok) throw new Error(await response.text() || '玩家清單刷新失敗')
  return response.json()
}

export async function stopMinecraftServer(serverId: string): Promise<void> {
  const response = await fetch(`/api/servers/${encodeURIComponent(serverId)}/stop`, { method: 'POST' })
  if (!response.ok) throw new Error(await response.text() || '關閉失敗')
}

export async function sendMinecraftCommand(serverId: string, command: string): Promise<void> {
  const response = await fetch(`/api/servers/${encodeURIComponent(serverId)}/console`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command }),
  })
  if (!response.ok) throw new Error(await response.text() || '指令傳送失敗')
}

export async function scanWorldProfiles(root: string): Promise<WorldProfile[]> {
  const response = await fetch('/api/world-profiles/scan', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ root }),
  })
  if (!response.ok) throw new Error('無法掃描目錄，請確認後端已啟動且目錄存在。')
  return response.json() as Promise<WorldProfile[]>
}

export async function fetchHealth(): Promise<BackendHealth | null> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' })
    if (!res.ok) return null
    return (await res.json()) as BackendHealth
  } catch {
    return null
  }
}

export async function fetchBackupFiles(serverId: string): Promise<[string, number][]> {
  const response = await fetch(`/api/servers/${encodeURIComponent(serverId)}/backups`)
  if (!response.ok) throw new Error('無法讀取備份清單')
  return response.json() as Promise<[string, number][]>
}

export async function renameBackupFile(serverId: string, old: string, next: string): Promise<void> {
  const response = await fetch(`/api/servers/${encodeURIComponent(serverId)}/backups/rename`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ old, new: next }),
  })
  if (!response.ok) throw new Error(await response.text() || '備份改名失敗')
}

export async function saveServerProperties(serverId: string, entries: import('../types/dashboard').PropertyEntry[]): Promise<void> {
  const response = await fetch(`/api/servers/${encodeURIComponent(serverId)}/properties`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entries: entries.map(({ key, value }) => [key, value]) }),
  })
  if (!response.ok) throw new Error(await response.text() || '設定檔儲存失敗')
}

export async function createServerBackup(serverId: string, name: string): Promise<void> {
  const response = await fetch(`/api/servers/${encodeURIComponent(serverId)}/backups/create`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
  })
  if (!response.ok) throw new Error(await response.text() || '建立備份失敗')
}

/**
 * Escapes CSV cells against Excel formula injection and prepends UTF-8 BOM.
 */
export function exportRowsToSafeCsv(headers: string[], rows: string[][]): string {
  const escapeCell = (val: string) => {
    const prefix = /^[=+\-@\t\r]/.test(val) ? "'" : ''
    const safe = `${prefix}${val}`.replace(/"/g, '""')
    return `"${safe}"`
  }
  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ]
  return `\uFEFF${lines.join('\r\n')}`
}
/** Resolve a converted Bedrock skin for a Floodgate UUID when Geyser has one. */
export async function getBedrockSkinTexture(uuid: string, signal: AbortSignal): Promise<string | null> {
  const compact = uuid.replace(/-/g, '').toLowerCase()
  if (!/^00000000000000000009[0-9a-f]{12}$/.test(compact)) return null
  const xuid = BigInt(`0x${compact.slice(16)}`).toString(10)
  try {
    const response = await fetch(`https://api.geysermc.org/v2/skin/${xuid}`, { signal })
    if (!response.ok) return null
    const data: { value?: string } = await response.json()
    if (!data.value) return null
    const skin = JSON.parse(atob(data.value)) as { textures?: { SKIN?: { url?: string } } }
    return skin.textures?.SKIN?.url?.match(/^https?:\/\/textures\.minecraft\.net\/texture\/([a-f0-9]+)$/i)?.[1] ?? null
  } catch {
    return null
  }
}
