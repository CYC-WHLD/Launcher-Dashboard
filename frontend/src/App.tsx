import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatNumber } from './formatNumber'
import { APP_VERSION } from './version'
import {
  Box,
  Cable,
  Fingerprint,
  FileText,
  MapPin,
  Monitor,
  Tag,
  User,
  Wifi,
  Ban,
  Check,
  Copy,
  Info,
  LayoutDashboard,
  Menu,
  Moon,
  OctagonX,
  Pencil,
  Play,
  RotateCcw,
  Settings,
  Shield,
  ShieldCheck,
  ShieldOff,
  Sun,
  Timer,
  UserMinus,
  Users,
  X,
} from 'lucide-react'
import { fetchHealth, fetchBackupFiles, renameBackupFile, renameServerProfile, scanWorldProfiles, startMinecraftServer, fetchMinecraftProcess, fetchTelemetry, refreshMinecraftPlayers, stopMinecraftServer, sendMinecraftCommand, saveServerProperties, createServerBackup, createMinecraftServer, type CreateServerRequest, type WorldProfile } from './api/client'
import {
  EMPTY_SERVER,
  INITIAL_AUDIT_LOGS,
  INITIAL_BACKUPS,
  INITIAL_CONSOLE_LOGS,
  INITIAL_DATAPACKS,
  INITIAL_MODS,
  INITIAL_PLAYERS,
  INITIAL_PROPERTIES,
  INITIAL_RUNTIME_CONFIG,
  INITIAL_SCHEDULES,
  INITIAL_SERVERS,
  INITIAL_TELEMETRY,
} from './api/initialData'
import { ConfirmDialog, type ConfirmRequest } from './components/ConfirmDialog'
import { PlayerAvatar } from './components/PlayerAvatar'
import {
  ConsolePanel,
  PerformancePanel,
  PlayerStatusPanel,
} from './components/OverviewPanels'
import {
  AuditView,
  PlayersView,
  SettingsHubView,
} from './components/SecondaryTabs'
import type {
  ConsoleLine,
  FontScale,
  NavTab,
  PlayerInfo,
  ScheduleItem,
  ServerInfo,
  ServerRuntimeConfig,
  ServerState,
  ThemeMode,
} from './types/dashboard'

type PanelId = 'perf' | 'players' | 'console'
type ControlAction = 'countdown' | 'restart' | 'force'

const DEFAULT_PANEL_ORDER: PanelId[] = ['perf', 'console', 'players']
const LAYOUT_STORAGE_KEY = 'mc-dashboard-panel-order-v1'
const SPLIT_STORAGE_KEY = 'mc-dashboard-split-v2'

const STATE_LABELS: Record<ServerState, string> = {
  stopped: '已停止',
  starting: '啟動中',
  running: '運行中',
  counting_down: '倒數中',
  stopping: '關閉中',
  restarting: '重啟中',
  crashed: '已崩潰',
  unknown: '接管中／未知',
}

const NAV_ITEMS: { id: NavTab; label: string; Icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: '主頁總覽', Icon: LayoutDashboard },
  { id: 'players', label: '玩家管理', Icon: Users },
  { id: 'settings', label: '伺服器設定', Icon: Settings },
  { id: 'audit', label: '權限與稽核', Icon: ShieldCheck },
]

const FONT_ORDER: FontScale[] = ['sm', 'md', 'lg']
const FONT_LABELS: Record<FontScale, string> = {
  sm: '小',
  md: '中',
  lg: '大',
}

function nowTimeStr() {
  return new Date().toTimeString().slice(0, 8)
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try { return localStorage.getItem('mc-dashboard-theme') === 'light' ? 'light' : 'dark' } catch { return 'dark' }
  })
  const [fontScale, setFontScale] = useState<FontScale>(() => {
    try {
      const value = localStorage.getItem('mc-dashboard-font')
      return value === 'sm' || value === 'lg' ? value : 'md'
    } catch { return 'md' }
  })
  useEffect(() => {
    try {
      localStorage.setItem('mc-dashboard-theme', theme)
      localStorage.setItem('mc-dashboard-font', fontScale)
    } catch { /* storage unavailable */ }
  }, [theme, fontScale])
  const [activeTab, setActiveTab] = useState<NavTab>('overview')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [backendConnected, setBackendConnected] = useState<boolean | null>(null)
  const [telemetry, setTelemetry] = useState(INITIAL_TELEMETRY)

  const [servers, setServers] = useState<ServerInfo[]>(INITIAL_SERVERS)
  const [activeServerId, setActiveServerId] = useState<string>('')
  const [logs, setLogs] = useState<ConsoleLine[]>(INITIAL_CONSOLE_LOGS)
  const [players, setPlayers] = useState(INITIAL_PLAYERS)
  const [refreshingPlayers, setRefreshingPlayers] = useState(false)
  const playerRefreshInFlight = useRef(false)
  const selectedId = useRef(activeServerId)
  selectedId.current = activeServerId
  const [runtimeConfig, setRuntimeConfig] = useState<ServerRuntimeConfig>(INITIAL_RUNTIME_CONFIG)
  const [schedules, setSchedules] = useState<ScheduleItem[]>(() => {
    try {
      const saved = localStorage.getItem('mc-dashboard-schedules-v1')
      if (saved) {
        const items: unknown = JSON.parse(saved)
        if (Array.isArray(items) && items.every((item) => item && typeof item.id === 'string' &&
          typeof item.label === 'string' && typeof item.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(item.time) &&
          (item.action === 'start' || item.action === 'stop') && typeof item.enabled === 'boolean' &&
          typeof item.countdownMinutes === 'number')) return items as ScheduleItem[]
      }
    } catch { /* storage unavailable */ }
    return INITIAL_SCHEDULES
  })
  useEffect(() => {
    try { localStorage.setItem('mc-dashboard-schedules-v1', JSON.stringify(schedules)) }
    catch { /* storage unavailable */ }
  }, [schedules])
  const [properties, setProperties] = useState(INITIAL_PROPERTIES)
  const [mods, setMods] = useState(INITIAL_MODS)
  const [datapacks, setDatapacks] = useState(INITIAL_DATAPACKS)
  const [profiles, setProfiles] = useState<WorldProfile[]>([])
  const profileProperties = useRef<Record<string, typeof INITIAL_PROPERTIES>>({})
  const restoredProfiles = useRef(false)
  const [editingServerName, setEditingServerName] = useState(false)
  const [serverNameDraft, setServerNameDraft] = useState('')
  const [pendingProfileRename, setPendingProfileRename] = useState<{ serverId: string; newName: string } | null>(null)
  const renameInFlight = useRef(false)

  const loadProfile = (profile: WorldProfile) => {
    let config = { ...INITIAL_RUNTIME_CONFIG, rootDir: profile.root, serverJar: profile.jar,
      launchArgs: profile.launchArgs ?? [], javaPath: profile.javaPath ?? INITIAL_RUNTIME_CONFIG.javaPath,
      minRamGb: profile.minRamGb ?? INITIAL_RUNTIME_CONFIG.minRamGb,
      maxRamGb: profile.maxRamGb ?? INITIAL_RUNTIME_CONFIG.maxRamGb,
      jvmArgs: profile.jvmArgs ?? INITIAL_RUNTIME_CONFIG.jvmArgs }
    try {
      const saved = localStorage.getItem(`mc-profile-config:${profile.root}`)
      if (saved) config = { ...config, ...JSON.parse(saved), rootDir: profile.root }
    } catch { /* storage unavailable */ }
    setRuntimeConfig(config)
    let savedProperties = profileProperties.current[profile.root]
    try {
      const saved = localStorage.getItem(`mc-profile-properties:${profile.root}`)
      if (!savedProperties && saved) savedProperties = JSON.parse(saved)
    } catch { /* storage unavailable */ }
    setProperties(savedProperties ?? profile.properties.map(([key, value]) => ({
      ...INITIAL_PROPERTIES.find((entry) => entry.key === key), key, value,
      needsRestart: INITIAL_PROPERTIES.find((entry) => entry.key === key)?.needsRestart ?? true,
    })))
    setMods(profile.mods.map((fileName) => ({
      id: fileName, fileName, name: fileName, version: '未知', loader: 'Unknown',
      sizeLabel: '—', enabled: !fileName.endsWith('.disabled'), description: '',
    })))
    setDatapacks(profile.datapacks.map((name) => ({
      id: name, name, enabled: !name.endsWith('.disabled'), requiresRestart: false, reason: '',
    })))
    try {
      const saved = localStorage.getItem(`mc-profile-schedules:${profile.root}`)
      setSchedules(saved ? JSON.parse(saved) : [])
    } catch { setSchedules([]) }
  }

  const handleScanProfiles = async (root: string, preferredRoot?: string) => {
    if (servers.some((server) => server.state !== 'stopped' && server.state !== 'crashed') && profiles.length)
      throw new Error('請先停止目前配置，再重新掃描。')
    const found = await scanWorldProfiles(root)
    setProfiles(found)
    if (found.length) {
      setServers(found.map((profile, index) => ({
        serverId: `profile-${index}`, displayName: profile.name, state: 'stopped',
        maintenanceMode: false, cooldownUntilMs: null, countdownUntilMs: null,
        version: '未知', bridgeConnected: false,
      })))
      const normalizeRoot = (value: string) => value.replace(/^\\\\\?\\/, '').replace(/[\\/]+$/, '').toLowerCase()
      const preferredIndex = preferredRoot ? found.findIndex((profile) => normalizeRoot(profile.root) === normalizeRoot(preferredRoot)) : -1
      const index = preferredIndex >= 0 ? preferredIndex : 0
      setActiveServerId(`profile-${index}`)
      loadProfile(found[index])
    }
    return found.length
  }

  const handleCreateServer = async (request: CreateServerRequest) => {
    if (servers.some((server) => server.state !== 'stopped' && server.state !== 'crashed'))
      throw new Error('請先停止目前伺服器，再建立新配置。')
    const createdRoot = await createMinecraftServer(request)
    return handleScanProfiles(request.parentDir, createdRoot)
  }

  const selectServer = (id: string) => {
    if (profiles.length && activeServerId !== id && servers.some((server) =>
      server.state !== 'stopped' && server.state !== 'crashed')) {
      appendLog('SYS', '請先停止目前配置，再切換。')
      return
    }
    setActiveServerId(id)
    const index = profiles.findIndex((_, i) => id === `profile-${i}`)
    if (index >= 0) loadProfile(profiles[index])
  }

  const applyProfileRename = async (id: string, nextName: string) => {
    const index = profiles.findIndex((_, profileIndex) => id === `profile-${profileIndex}`)
    const profile = profiles[index]
    if (!profile) throw new Error('找不到伺服器配置')
    const newRoot = await renameServerProfile(id, nextName)
    const migrateStorage = (key: string) => {
      const oldKey = `${key}${profile.root}`
      const newKey = `${key}${newRoot}`
      try {
        const saved = localStorage.getItem(oldKey)
        if (saved !== null) { localStorage.setItem(newKey, saved); localStorage.removeItem(oldKey) }
      } catch { /* storage unavailable */ }
    }
    migrateStorage('mc-profile-config:')
    migrateStorage('mc-profile-properties:')
    migrateStorage('mc-profile-schedules:')
    if (profileProperties.current[profile.root]) {
      profileProperties.current[newRoot] = profileProperties.current[profile.root]
      delete profileProperties.current[profile.root]
    }
    const renamed = { ...profile, name: nextName, root: newRoot }
    setProfiles((previous) => previous.map((item, profileIndex) => profileIndex === index ? renamed : item))
    setServers((previous) => previous.map((server) => server.serverId === id ? { ...server, displayName: nextName } : server))
    if (activeServerId === id) loadProfile(renamed)
    appendLog('SYS', `伺服器已重新命名為 ${nextName}，資料夾與設定路徑已同步。`)
  }

  const commitServerName = async () => {
    const nextName = serverNameDraft.trim()
    if (!nextName) { setEditingServerName(false); return }
    if (nextName === activeServer.displayName) { setEditingServerName(false); return }
    if (activeServer.state !== 'stopped' && activeServer.state !== 'crashed') {
      setPendingProfileRename({ serverId: activeServerId, newName: nextName })
      setEditingServerName(false)
      appendLog('SYS', `伺服器將於完全停止後改名為 ${nextName}，並同步重新命名資料夾。`)
      return
    }
    try {
      await applyProfileRename(activeServerId, nextName)
      setEditingServerName(false)
    } catch (error) {
      appendLog('WARN', error instanceof Error ? error.message : '伺服器改名失敗')
    }
  }

  useEffect(() => {
    if (!pendingProfileRename || renameInFlight.current) return
    const server = servers.find((item) => item.serverId === pendingProfileRename.serverId)
    if (!server || (server.state !== 'stopped' && server.state !== 'crashed')) return
    renameInFlight.current = true
    void applyProfileRename(pendingProfileRename.serverId, pendingProfileRename.newName)
      .catch((error) => appendLog('WARN', error instanceof Error ? error.message : '伺服器改名失敗'))
      .finally(() => { renameInFlight.current = false; setPendingProfileRename(null) })
  }, [pendingProfileRename, servers, profiles, activeServerId])

  useEffect(() => {
    if (!backendConnected || restoredProfiles.current) return
    restoredProfiles.current = true
    try {
      const root = localStorage.getItem('mc-profile-parent')
      if (root) void handleScanProfiles(root).catch(() => {})
    } catch { /* storage unavailable */ }
  }, [backendConnected])

  useEffect(() => {
    const index = profiles.findIndex((_, i) => activeServerId === `profile-${i}`)
    if (index < 0) return
    try { localStorage.setItem(`mc-profile-schedules:${profiles[index].root}`, JSON.stringify(schedules)) }
    catch { /* storage unavailable */ }
  }, [profiles, activeServerId, schedules])
  const [backups, setBackups] = useState(INITIAL_BACKUPS)
  const restartPending = useRef<Record<string, boolean>>({})
  const [auditLogs] = useState(INITIAL_AUDIT_LOGS)
  const [detailCopiedUuid, setDetailCopiedUuid] = useState(false)
  const [detailCopiedName, setDetailCopiedName] = useState(false)

  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null)
  const [pendingControl, setPendingControl] = useState<ControlAction | null>(null)
  const [countdownTooltip, setCountdownTooltip] = useState<{ x: number; y: number } | null>(null)
  const [resetPending, setResetPending] = useState(false)
  useEffect(() => {
    if (!resetPending) return
    const timer = window.setTimeout(() => setResetPending(false), 6000)
    const cancel = (e: KeyboardEvent) => { if (e.key === 'Escape') setResetPending(false) }
    window.addEventListener('keydown', cancel)
    return () => { window.clearTimeout(timer); window.removeEventListener('keydown', cancel) }
  }, [resetPending])
  const [detailPlayer, setDetailPlayer] = useState<PlayerInfo | null>(null)
  const [contextMenu, setContextMenu] = useState<{
    player: PlayerInfo
    x: number
    y: number
  } | null>(null)

  const [nowMs, setNowMs] = useState(() => Date.now())
  const [panelOrder, setPanelOrder] = useState<PanelId[]>(() => {
    try {
      const saved = localStorage.getItem(LAYOUT_STORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved) as PanelId[]
        if (parsed.length === 3) return parsed
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_PANEL_ORDER
  })
  const [draggingPanel, setDraggingPanel] = useState<PanelId | null>(null)
  const [leftWidthPct, setLeftWidthPct] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem(SPLIT_STORAGE_KEY))
      if (Number.isFinite(saved) && saved >= 30 && saved <= 72) return saved
    } catch {
      // ignore
    }
    return null
  })
  const [isSplitting, setIsSplitting] = useState(false)
  const [topPanelPct, setTopPanelPct] = useState<number | null>(() => {
    try {
      const value = Number(localStorage.getItem('mc-dashboard-row-split-v2'))
      return value >= 25 && value <= 75 ? value : null
    } catch { return null }
  })
  const [isRowSplitting, setIsRowSplitting] = useState(false)
  const leftPanelsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    try {
      if (topPanelPct === null) localStorage.removeItem('mc-dashboard-row-split-v2')
      else localStorage.setItem('mc-dashboard-row-split-v2', String(topPanelPct))
    } catch { /* storage unavailable */ }
  }, [topPanelPct])
  const gridRef = useRef<HTMLDivElement>(null)
  const detailDialogRef = useRef<HTMLDialogElement>(null)

  const activeServer = useMemo(
    () => servers.find((s) => s.serverId === activeServerId) ?? servers[0] ?? EMPTY_SERVER,
    [servers, activeServerId],
  )
  const serverProcessActive = servers.some((server) => server.state !== 'stopped' && server.state !== 'crashed')

  const refreshPlayers = useCallback(async (manual = false) => {
    if (!backendConnected || !activeServerId || playerRefreshInFlight.current) return
    playerRefreshInFlight.current = true
    setRefreshingPlayers(true)
    try {
      const rows = await refreshMinecraftPlayers(activeServerId)
      if (selectedId.current !== activeServerId) return
      setPlayers((previous) => {
        const online = new Set(rows.map(([uuid]) => uuid))
        const opUuids = new Set(rows.filter(([, , isOp]) => isOp).map(([uuid]) => uuid))
        const known = new Map(previous.map((player) => [player.uuid, player]))
        const current: PlayerInfo[] = rows.map(([uuid, name, isOp, dimension, coords]) => ({
          platform: uuid.toLowerCase().startsWith('00000000-0000-0000-0009-') ? 'Bedrock' : 'Java',
          version: '未知', dimension, coords, pingMs: null,
          isBanned: false, ...known.get(uuid), uuid, name, online: true, isOp,
        }))
        return [...current, ...previous.filter((player) => !online.has(player.uuid)).map((player) => ({ ...player, online: false, isOp: opUuids.has(player.uuid) }))]
      })
      setDetailPlayer((selected) => {
        if (!selected) return selected
        const row = rows.find(([uuid]) => uuid === selected.uuid)
        if (!row) return selected.online ? { ...selected, online: false } : selected
        const [, name, isOp, dimension, coords] = row
        return { ...selected, name, isOp, dimension, coords, online: true,
          platform: selected.uuid.toLowerCase().startsWith('00000000-0000-0000-0009-') ? 'Bedrock' : 'Java' }
      })
    } catch (error) {
      if (manual && selectedId.current === activeServerId)
        setLogs((previous) => [...previous.slice(-299), { id: String(Date.now()), time: nowTimeStr(), level: 'WARN', text: error instanceof Error ? error.message : '玩家刷新失敗' }])
    } finally { playerRefreshInFlight.current = false; setRefreshingPlayers(false) }
  }, [backendConnected, activeServerId])

  useEffect(() => { setPlayers([]) }, [activeServerId])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
  }, [theme])

  useEffect(() => {
    document.documentElement.dataset.font = fontScale
  }, [fontScale])

  useEffect(() => {
    void fetchHealth().then((h) => setBackendConnected(Boolean(h?.ok)))
  }, [])

  useEffect(() => {
    if (!backendConnected) return
    let cancelled = false
    const sample = async () => {
      try {
        const result = await fetchTelemetry(activeServerId)
        if (!cancelled) setTelemetry(result)
      } catch { if (!cancelled) setTelemetry(INITIAL_TELEMETRY) }
    }
    void sample()
    const timer = window.setInterval(() => void sample(), 3000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [backendConnected, activeServerId])

  useEffect(() => {
    if (!backendConnected || !profiles.length) return
    let cancelled = false
    void fetchBackupFiles(activeServerId).then((files) => {
      if (cancelled) return
      setBackups(files.map(([fileName, bytes]) => ({
        id: fileName, fileName, format: fileName.toLowerCase().endsWith('.tar.gz') ? 'tar.gz' : 'zip',
        sizeLabel: `${formatNumber(bytes / 1048576)} MB`, createdAt: '—', daysAgo: null, status: '成功', pinned: false,
      })))
    }).catch(() => { if (!cancelled) setBackups([]) })
    return () => { cancelled = true }
  }, [backendConnected, activeServerId, profiles])

  const renameBackup = async (id: string, name: string) => {
    const backup = backups.find((b) => b.id === id)
    if (!backup) throw new Error('找不到備份')
    const extension = backup.format === 'zip' ? '.zip' : '.tar.gz'
    if (!name || /[<>:"/\\|?*\x00-\x1f]/.test(name) || !name.toLowerCase().endsWith(extension)) throw new Error('檔名無效或副檔名已變更')
    if (backups.some((b) => b.id !== id && b.fileName.toLowerCase() === name.toLowerCase())) throw new Error('同名備份已存在')
    if (backendConnected) await renameBackupFile(activeServerId, backup.fileName, name)
    setBackups((prev) => prev.map((b) => b.id === id ? { ...b, fileName: name } : b))
  }

  const createBackup = async (baseName: string, format: 'zip' | 'tar.gz') => {
    if (format !== 'zip') throw new Error('目前實際壓縮只支援 ZIP')
    await createServerBackup(activeServerId, `${baseName}.zip`)
    const files = await fetchBackupFiles(activeServerId)
    setBackups(files.map(([fileName, bytes]) => ({
      id: fileName, fileName, format: fileName.toLowerCase().endsWith('.tar.gz') ? 'tar.gz' : 'zip',
      sizeLabel: `${formatNumber(bytes / 1048576)} MB`, createdAt: '—', daysAgo: null, status: '成功', pinned: false,
    })))
  }

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const stopServer = useCallback(async (id: string) => {
    setServers((previous) => previous.map((server) => server.serverId === id
      ? { ...server, state: 'stopping', countdownUntilMs: null } : server))
    try { await stopMinecraftServer(id) }
    catch (error) {
      setServers((previous) => previous.map((server) => server.serverId === id ? { ...server, state: 'running' } : server))
      setLogs((previous) => [...previous.slice(-299), { id: String(Date.now()), time: nowTimeStr(), level: 'WARN', text: error instanceof Error ? error.message : '關閉失敗' }])
    }
  }, [])
  useEffect(() => {
    for (const server of servers) {
      if (server.state === 'counting_down' && server.countdownUntilMs !== null && server.countdownUntilMs <= nowMs)
        void stopServer(server.serverId)
    }
  }, [nowMs, servers, stopServer])

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(panelOrder))
    } catch {
      // ignore
    }
  }, [panelOrder])

  useEffect(() => {
    try {
      if (leftWidthPct === null) localStorage.removeItem(SPLIT_STORAGE_KEY)
      else localStorage.setItem(SPLIT_STORAGE_KEY, String(leftWidthPct))
    } catch {
      // ignore
    }
  }, [leftWidthPct])

  useEffect(() => {
    if (!isSplitting) return
    const onMove = (e: PointerEvent) => {
      const el = gridRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0) return
      const pct = ((e.clientX - rect.left) / rect.width) * 100
      setLeftWidthPct(Math.max(30, Math.min(72, pct)))
    }
    const onUp = () => setIsSplitting(false)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [isSplitting])

  useEffect(() => {
    const closeMenu = () => setContextMenu(null)
    window.addEventListener('click', closeMenu)
    return () => window.removeEventListener('click', closeMenu)
  }, [])

  useEffect(() => {
    const dialog = detailDialogRef.current
    if (!dialog) return
    if (detailPlayer && !dialog.open) dialog.showModal()
    if (!detailPlayer && dialog.open) dialog.close()
  }, [detailPlayer])

  const appendLog = (level: ConsoleLine['level'], text: string) => {
    setLogs((prev) => [
      ...prev.slice(-299),
      { id: `${Date.now()}-${Math.random()}`, time: nowTimeStr(), level, text },
    ])
  }

  const updateActiveServer = (updater: (s: ServerInfo) => ServerInfo) => {
    setServers((prev) =>
      prev.map((s) => (s.serverId === activeServer.serverId ? updater(s) : s)),
    )
  }

  const cooldownSec = activeServer.cooldownUntilMs
    ? Math.max(0, Math.ceil((activeServer.cooldownUntilMs - nowMs) / 1000))
    : 0
  const countdownSec = activeServer.countdownUntilMs
    ? Math.max(0, Math.ceil((activeServer.countdownUntilMs - nowMs) / 1000))
    : 0

  const formatMmSs = (sec: number) => {
    const m = Math.floor(sec / 60)
    const s = sec % 60
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }

  const requestPlayerBan = (player: PlayerInfo) => {
    const banned = !player.isBanned
    setConfirmRequest({
      title: banned ? `確定要封鎖 ${player.name}？` : `解除封鎖 ${player.name}？`,
      description: `UUID：${player.uuid}`,
      serverName: activeServer.displayName,
      confirmLabel: banned ? '確定封鎖' : '解除封鎖',
      danger: banned,
      allowReason: true,
      onConfirm: (reason) => {
        setPlayers((prev) => prev.map((p) => p.uuid === player.uuid
          ? { ...p, isBanned: banned, online: banned ? false : p.online, banReason: banned ? reason : undefined }
          : p))
        appendLog('WARN', `模擬執行 ${banned ? 'ban' : 'pardon'} ${player.name}${reason ? `，理由：${reason}` : ''}`)
      },
    })
  }

  const processSequences = useRef<Record<string, number>>({})
  useEffect(() => {
    if (!backendConnected || !profiles.length) return
    let cancelled = false
    let fetching = false
    const poll = async () => {
      if (fetching) return
      fetching = true
      try {
        const result = await fetchMinecraftProcess(activeServerId)
        if (cancelled) return
        const last = processSequences.current[activeServerId] ?? 0
        const lines = result.lines.filter((line) => line.sequence > last)
        if (lines.length) {
          processSequences.current[activeServerId] = lines[lines.length - 1].sequence
          const playerChanged = lines.some((line) => / joined the game| left the game| joined with entity| logged in with entity/i.test(line.text))
          const visibleLines = lines.filter((line) => !/players online:|has the following entity data:|Failed to execute .*data get entity/i.test(line.text))
          if (playerChanged) void refreshPlayers()
          if (visibleLines.length) setLogs((previous) => [...previous, ...visibleLines.map((line) => ({
            id: `${activeServerId}-${line.sequence}-${Date.now()}`, time: nowTimeStr(), level: 'INFO' as const, text: line.text,
          }))].slice(-300))
        }
        setServers((previous) => previous.map((server) => server.serverId !== activeServerId ? server : {
          ...server, state: result.running ? (server.state === 'counting_down' || server.state === 'stopping' ? server.state : 'running') : 'stopped',
          cooldownUntilMs: !result.running && server.state === 'stopping' ? Date.now() + 20_000 : server.cooldownUntilMs,
        }))
        if (!result.running && restartPending.current[activeServerId]) {
          delete restartPending.current[activeServerId]
          const profile = profiles.find((_, index) => activeServerId === `profile-${index}`)
          if (profile) void startMinecraftServer(activeServerId, { ...INITIAL_RUNTIME_CONFIG, ...runtimeConfig, rootDir: profile.root, serverJar: runtimeConfig.serverJar || profile.jar })
        }
      } catch { /* keep the last known state */ }
      finally { fetching = false }
    }
    void poll()
    const timer = window.setInterval(() => void poll(), 1000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [backendConnected, profiles, activeServerId, refreshPlayers, runtimeConfig])

  const handleStart = async () => {
    if (cooldownSec > 0 || activeServer.state === 'running' || activeServer.state === 'starting') return
    setPendingControl(null)
    if (!backendConnected || !profiles.length) {
      appendLog('WARN', '請先連接本機後端並掃描伺服器配置。')
      return
    }
    updateActiveServer((s) => ({ ...s, state: 'starting' }))
    try {
      await startMinecraftServer(activeServerId, runtimeConfig)
      processSequences.current[activeServerId] = 0
      updateActiveServer((s) => ({ ...s, state: 'running', cooldownUntilMs: null }))
      appendLog('SYS', `已啟動 ${activeServer.displayName} 的 Java 進程。`)
    } catch (error) {
      updateActiveServer((s) => ({ ...s, state: 'stopped' }))
      appendLog('WARN', error instanceof Error ? error.message : '啟動失敗')
    }
  }

  useEffect(() => {
    setPendingControl(null)
  }, [activeServerId])

  useEffect(() => {
    if (!pendingControl) return
    const timeout = window.setTimeout(() => setPendingControl(null), 6000)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPendingControl(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timeout)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [pendingControl])

  useEffect(() => {
    if (!countdownTooltip) return
    const hide = () => setCountdownTooltip(null)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [countdownTooltip])

  const requestControlConfirmation = (action: ControlAction, request: ConfirmRequest) => {
    if (pendingControl === action) {
      setPendingControl(null)
      request.onConfirm()
    } else {
      setPendingControl(action)
    }
  }

  const handleCountdownStop = () => {
    if (activeServer.state === 'counting_down') {
      setPendingControl(null)
      updateActiveServer((s) => ({
        ...s,
        state: 'running',
        countdownUntilMs: null,
      }))
      appendLog('SYS', '已取消關機倒數，並廣播取消通知。')
      return
    }
    if (activeServer.state !== 'running') return
    requestControlConfirmation('countdown', {
      title: '開始倒數關閉伺服器？',
      description: '將先廣播倒數通知，倒數結束後執行 save-all flush → stop，關機後啟動鎖定 20 秒。',
      serverName: activeServer.displayName,
      confirmLabel: '開始 30 分鐘倒數',
      danger: true,
      onConfirm: () => {
        updateActiveServer((s) => ({
          ...s,
          state: 'counting_down',
          countdownUntilMs: Date.now() + 30 * 60_000,
        }))
        void sendMinecraftCommand(activeServerId, 'say 伺服器將於 30 分鐘後關閉')
        appendLog('SYS', '已開始 30 分鐘關機倒數')
      },
    })
  }

  const handleRestart = () => {
    if (activeServer.state !== 'running' && activeServer.state !== 'counting_down') return
    requestControlConfirmation('restart', {
      title: '立即重啟伺服器？',
      description: '重啟前將執行 save-all flush，並自動清空前端終端機畫面（保留後端日誌）。',
      serverName: activeServer.displayName,
      confirmLabel: '立即重啟',
      danger: true,
      onConfirm: () => {
        restartPending.current[activeServerId] = true
        void stopServer(activeServerId)
        appendLog('SYS', '已要求儲存並重啟伺服器。')
      },
    })
  }

  const handleForceKill = () => {
    requestControlConfirmation('force', {
      title: '確定要關閉伺服器？',
      description: '儲存世界後停止 Java 伺服器。',
      serverName: activeServer.displayName,
      confirmLabel: '關閉',
      danger: true,
      onConfirm: () => {
        void stopServer(activeServerId)
        appendLog('SYS', '已要求儲存世界並關閉伺服器。')
      },
    })
  }

  const handleSendCommand = async (cmd: string): Promise<string | null> => {
    if (/[\r\n]/.test(cmd)) return '指令不可包含換行符號'
    if (cmd.length > 512) return '指令長度超過上限 (512)'
    if (!backendConnected || !profiles.length) return '請先連接後端並掃描伺服器目錄'
    if (activeServer.state !== 'running' && activeServer.state !== 'counting_down') return '伺服器未執行'
    appendLog('CMD', cmd)
    try { await sendMinecraftCommand(activeServerId, cmd); return null }
    catch (error) { return error instanceof Error ? error.message : '指令傳送失敗' }
  }

  const handleDropOn = (target: PanelId) => {
    if (!draggingPanel || draggingPanel === target) return
    setPanelOrder((prev) => {
      const next = [...prev]
      const fromIdx = next.indexOf(draggingPanel)
      const toIdx = next.indexOf(target)
      next.splice(fromIdx, 1)
      next.splice(toIdx, 0, draggingPanel)
      return next
    })
    setDraggingPanel(null)
  }

  const renderPanel = (id: PanelId) => {
    const dragProps = {
      draggable: true,
      dragging: draggingPanel === id,
      onDragStart: () => setDraggingPanel(id),
      onDragOver: (e: React.DragEvent) => e.preventDefault(),
      onDrop: () => handleDropOn(id),
    }
    if (id === 'perf') {
      return (
        <PerformancePanel
          key={id}
          telemetry={telemetry}
          serverState={activeServer.state}
          dragProps={dragProps}
        />
      )
    }
    if (id === 'players') {
      return (
        <PlayerStatusPanel
          key={id}
          players={players}
          refreshing={refreshingPlayers}
          onRefresh={() => void refreshPlayers()}
          onSelectPlayer={setDetailPlayer}
          onOpenContextMenu={(player, x, y) => setContextMenu({ player, x, y })}
          dragProps={dragProps}
        />
      )
    }
    return (
      <ConsolePanel
        key={id}
        logs={logs}
        onClearLogs={() => setLogs([])}
        onSendCommand={handleSendCommand}
        dragProps={dragProps}
      />
    )
  }

  return (
    <div className="mc-app">
      {/* Compact Top Bar (No host CPU/RAM here per SPEC §6) */}
      <header className="mc-topbar">
        <div className="mc-topbar-left">
          <button
            type="button"
            className="btn btn-sm btn-square btn-quiet mc-mobile-menu-btn"
            aria-label="開啟導覽選單"
            onClick={() => setMobileMenuOpen((v) => !v)}
          >
            <Menu size={16} aria-hidden="true" />
          </button>

          <img
            className="mc-server-brand"
            src={theme === 'light' ? '/class08-transparent.png' : '/class08-white-eight.png'}
            alt="Class08"
          />
          {editingServerName ? (
            <div className="mc-server-name-editor">
              <input autoFocus className="input" aria-label="新的伺服器與資料夾名稱" value={serverNameDraft}
                onChange={(event) => setServerNameDraft(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void commitServerName() } if (event.key === 'Escape') setEditingServerName(false) }} />
              <button type="button" className="btn btn-sm btn-square btn-primary" aria-label="儲存伺服器名稱" onClick={() => void commitServerName()}><Check size={15} /></button>
              <button type="button" className="btn btn-sm btn-square btn-quiet" aria-label="取消伺服器改名" onClick={() => setEditingServerName(false)}><X size={15} /></button>
            </div>
          ) : !serverProcessActive && !pendingProfileRename ? (
            <div className="mc-server-selector-group">
              <select className="select mc-server-select" aria-label="切換伺服器" value={activeServerId}
                onChange={(event) => selectServer(event.target.value)}>
                {servers.map((server) => <option key={server.serverId} value={server.serverId}>{server.displayName}</option>)}
              </select>
              {profiles.length > 0 && <button type="button" className="btn btn-sm btn-square btn-quiet" aria-label="重新命名伺服器與資料夾"
                title="重新命名伺服器與資料夾" onClick={() => { setServerNameDraft(activeServer.displayName); setEditingServerName(true) }}><Pencil size={15} /></button>}
            </div>
          ) : (
            <button type="button" className="mc-current-server-name" aria-label="重新命名目前伺服器與資料夾"
              title={pendingProfileRename ? `停止後將改名為 ${pendingProfileRename.newName}` : '點擊重新命名；停止後同步改資料夾'}
              onClick={() => { setServerNameDraft(activeServer.displayName); setEditingServerName(true) }}>
              <span>{activeServer.displayName}</span><Pencil size={14} aria-hidden="true" />
              {pendingProfileRename && <small>停止後改名</small>}
            </button>
          )}

          <span className="mc-status-pill" title={backendConnected ? '已連線至本機後端' : '目前為前端模擬預覽'}>
            <span className="mc-status-dot" data-state={activeServer.state} />
            {STATE_LABELS[activeServer.state]}
          </span>

          <label className="mc-maint-toggle">
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={activeServer.maintenanceMode}
              onChange={(e) =>
                updateActiveServer((s) => ({ ...s, maintenanceMode: e.target.checked }))
              }
            />
            <span className="mc-maint-label">
              {activeServer.maintenanceMode ? '維護中' : '維護模式'}
            </span>
          </label>
        </div>

        <div className="mc-topbar-right">
          <button
            type="button"
            className="btn btn-sm mc-display-control"
            aria-label={`切換字體大小（目前：${FONT_LABELS[fontScale]}）`}
            title={`點擊切換字體大小（目前：${FONT_LABELS[fontScale]}）`}
            onClick={() =>
              setFontScale((prev) => {
                const idx = FONT_ORDER.indexOf(prev)
                return FONT_ORDER[(idx + 1) % FONT_ORDER.length]
              })
            }
          >
            <span>{FONT_LABELS[fontScale]}</span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-square mc-display-control"
            aria-label={theme === 'dark' ? '切換為亮色主題' : '切換為暗色主題'}
            title={theme === 'dark' ? '切換為亮色' : '切換為暗色'}
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
          </button>

          {activeTab === 'overview' && (
            <button
              type="button"
                className="btn btn-sm btn-quiet btn-square mc-reset-button"
              onClick={() => {
                  if (!resetPending) { setResetPending(true); return }
                setPanelOrder(DEFAULT_PANEL_ORDER)
                  setLeftWidthPct(null)
                  setTopPanelPct(null)
                  setResetPending(false)
              }}
                data-tooltip={resetPending ? '再次點擊確認重設' : '重設排版'}
                aria-label={resetPending ? '確認重設排版' : '重設排版'}
            >
                {resetPending ? <Check size={16} aria-hidden="true" /> : <RotateCcw size={16} aria-hidden="true" />}
            </button>
          )}
        </div>
      </header>

      <div className="mc-body">
        <div
          className="mc-sidebar-backdrop"
          data-open={mobileMenuOpen ? 'true' : 'false'}
          onClick={() => setMobileMenuOpen(false)}
        />

        {/* Left Fixed Sidebar */}
        <aside className="mc-sidebar" data-open={mobileMenuOpen ? 'true' : 'false'}>
          <nav className="mc-nav-list" aria-label="主導覽">
            {NAV_ITEMS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                className="btn btn-quiet mc-nav-item"
                data-nav={id}
                aria-current={activeTab === id ? 'page' : undefined}
                onClick={() => {
                  setActiveTab(id)
                  setMobileMenuOpen(false)
                }}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </nav>

          {/* Stacked Square Control Buttons */}
          <div className="mc-control-stack" role="group" aria-label="伺服器控制">
            <button
              type="button"
                className="btn btn-primary mc-control-btn"
                data-action="start"
              disabled={(activeServer.state !== 'stopped' && activeServer.state !== 'crashed') || cooldownSec > 0}
              onClick={handleStart}
            >
              <Play size={15} aria-hidden="true" />
              <span>啟動</span>
              {cooldownSec > 0 && <span className="mc-control-btn-sub">冷卻 {cooldownSec}s</span>}
            </button>

            <button
              type="button"
                data-action="countdown"
                data-tooltip={activeServer.state === 'counting_down' ? '取消關機倒數' : '倒數 30 分鐘關閉'}
                aria-label={activeServer.state === 'counting_down' ? '取消關機倒數' : '倒數 30 分鐘關閉'}
              onMouseEnter={(event) => {
                const rect = event.currentTarget.getBoundingClientRect()
                setCountdownTooltip({ x: rect.right + 8, y: rect.top + rect.height / 2 })
              }}
              onMouseLeave={() => setCountdownTooltip(null)}
              onFocus={(event) => {
                const rect = event.currentTarget.getBoundingClientRect()
                setCountdownTooltip({ x: rect.right + 8, y: rect.top + rect.height / 2 })
              }}
              onBlur={() => setCountdownTooltip(null)}
              className={
                activeServer.state === 'counting_down'
                  ? 'btn btn-danger mc-control-btn'
                  : 'btn mc-control-btn'
              }
              disabled={activeServer.state !== 'running' && activeServer.state !== 'counting_down'}
              onClick={handleCountdownStop}
            >
              <Timer size={15} aria-hidden="true" />
                <span>{activeServer.state === 'counting_down' ? '取消倒數' : pendingControl === 'countdown' ? '確認倒數' : '倒數'}</span>
              {activeServer.state === 'counting_down' && (
                <span className="mc-control-btn-sub">{formatMmSs(countdownSec)}</span>
              )}
            </button>
            {countdownTooltip && createPortal(
              <span role="tooltip" className="mc-control-tooltip" style={{ left: countdownTooltip.x, top: countdownTooltip.y }}>
                {activeServer.state === 'counting_down' ? '取消關機倒數' : '倒數 30 分鐘關閉'}
              </span>, document.body,
            )}

            <button
              type="button"
                data-action="restart"
              className="btn mc-control-btn"
              disabled={activeServer.state !== 'running' && activeServer.state !== 'counting_down'}
              onClick={handleRestart}
            >
              <RotateCcw size={15} aria-hidden="true" />
                <span>{pendingControl === 'restart' ? '確認重啟' : '重啟'}</span>
            </button>

            <button
              type="button"
                data-action="force"
              className="btn btn-danger mc-control-btn"
              aria-label="關閉伺服器"
              title="儲存世界並關閉伺服器"
              disabled={activeServer.state === 'stopped'}
              onClick={handleForceKill}
            >
              <OctagonX size={15} aria-hidden="true" />
                <span>{pendingControl === 'force' ? '確認關閉' : '關閉'}</span>
            </button>
          </div>
          <div className="mc-sidebar-brand">
            <img className="mc-version-block" src="/blocks/grass-icon.png" alt="" />
            <span><FileText size={16} aria-hidden="true" /> {APP_VERSION}</span>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="mc-main">
          {activeTab === 'overview' && (
            <div
              ref={gridRef}
              className="mc-overview-grid"
                style={{ ['--mc-left-col' as string]: leftWidthPct === null ? 'min(28rem, 60%)' : `${leftWidthPct.toFixed(1)}%` }}
            >
                <div ref={leftPanelsRef} className="mc-left-panels" data-resized={topPanelPct !== null} style={{
                  '--mc-top-row': topPanelPct === null ? 'auto' : `${topPanelPct}fr`, '--mc-bottom-row': topPanelPct === null ? 'auto' : `${100 - topPanelPct}fr`,
                  '--mc-top-default': panelOrder.filter((id) => id !== 'console')[0] === 'players' ? 'var(--mc-player-default-height, 19.5rem)' : 'max-content',
                  '--mc-bottom-default': panelOrder.filter((id) => id !== 'console')[1] === 'players' ? 'var(--mc-player-default-height, 19.5rem)' : 'max-content',
                  '--mc-top-min': '12rem',
                  '--mc-bottom-min': '12rem',
                } as React.CSSProperties}>
                  {renderPanel(panelOrder.filter((id) => id !== 'console')[0])}
                  <div className="mc-row-splitter" role="separator" aria-orientation="horizontal" aria-label="調整上下區塊高度" aria-valuenow={Math.round(topPanelPct ?? 60)} aria-valuemin={25} aria-valuemax={75} tabIndex={0} data-active={isRowSplitting}
                    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setIsRowSplitting(true) }}
                    onPointerMove={(e) => {
                      if (!isRowSplitting || !leftPanelsRef.current) return
                      const rect = leftPanelsRef.current.getBoundingClientRect()
                      setTopPanelPct(Math.max(25, Math.min(75, ((e.clientY - rect.top) / rect.height) * 100)))
                    }}
                    onPointerUp={() => setIsRowSplitting(false)}
                    onPointerCancel={() => setIsRowSplitting(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                        e.preventDefault()
                        setTopPanelPct((v) => Math.max(25, Math.min(75, (v ?? 60) + (e.key === 'ArrowUp' ? -5 : 5))))
                      }
                    }} />
                  {renderPanel(panelOrder.filter((id) => id !== 'console')[1])}
              </div>
              <div
                className="mc-splitter"
                role="separator"
                aria-orientation="vertical"
                aria-label="拖曳調整左右欄寬"
                data-active={isSplitting ? 'true' : 'false'}
                onPointerDown={() => setIsSplitting(true)}
              />
              <div className="mc-console-col" style={{ minWidth: 0 }}>
                {renderPanel('console')}
              </div>
            </div>
          )}

          {activeTab === 'players' && (
            <PlayersView
              onRefresh={() => void refreshPlayers(true)}
              refreshing={refreshingPlayers}
                onBanToggle={requestPlayerBan}
              players={players}
              serverName={activeServer.displayName}
              onRequestConfirm={setConfirmRequest}
              onSelectPlayer={setDetailPlayer}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsHubView
                key={activeServerId}
                serverId={activeServerId}
                onRenameBackup={renameBackup}
                backupPreview={!backendConnected}
              serverName={activeServer.displayName}
              runtimeConfig={runtimeConfig}
              onScanProfiles={handleScanProfiles}
              onCreateServer={handleCreateServer}
              onSaveRuntimeConfig={(next) => {
                const profile = profiles.find((_, index) => activeServerId === `profile-${index}`)
                const saved = { ...next, rootDir: profile?.root ?? next.rootDir }
                setRuntimeConfig(saved)
                if (profile) {
                  try { localStorage.setItem(`mc-profile-config:${profile.root}`, JSON.stringify(saved)) } catch { /* storage unavailable */ }
                }
                appendLog(
                  'SYS',
                  `已更新伺服器配置（${next.minRamGb}G–${next.maxRamGb}G，根目錄：${next.rootDir}）。`,
                )
              }}
              properties={properties}
              onSaveProperties={async (next) => {
                setProperties(next)
                if (profiles.length) {
                  profileProperties.current[runtimeConfig.rootDir] = next
                  try { localStorage.setItem(`mc-profile-properties:${runtimeConfig.rootDir}`, JSON.stringify(next)) } catch { /* storage unavailable */ }
                }
                await saveServerProperties(activeServerId, next)
                appendLog('SYS', 'server.properties 已寫入伺服器目錄，需重啟的項目將於下次啟動生效。')
              }}
              schedules={schedules}
              onToggleSchedule={(id) =>
                setSchedules((prev) =>
                  prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)),
                )
              }
              onAddSchedule={(item) => {
                setSchedules((prev) => [
                  ...prev,
                  { ...item, id: `s-${Date.now()}` },
                ])
                appendLog('SYS', `已新增排程：${item.time} ${item.label}`)
              }}
              onDeleteSchedule={(id) => {
                setSchedules((prev) => prev.filter((s) => s.id !== id))
                appendLog('SYS', '已移除指定排程。')
              }}
              onSaveScheduleOrder={(items) => setSchedules([...items].sort((a, b) => a.time.localeCompare(b.time)))}
              mods={mods}
              datapacks={datapacks}
              backups={backups}
              onTogglePinBackup={(id) =>
                setBackups((prev) =>
                  prev.map((b) => (b.id === id ? { ...b, pinned: !b.pinned } : b)),
                )
              }
              onCreateBackup={createBackup}
              onRequestConfirm={setConfirmRequest}
            />
          )}

          {activeTab === 'audit' && <AuditView logs={auditLogs} />}
        </main>
      </div>

      {/* Player Context Menu (Right-click or ⋯) */}
      {contextMenu && (
        <div
          className="mc-context-menu"
          style={{
            top: Math.min(contextMenu.y, window.innerHeight - 200),
            left: Math.min(contextMenu.x, window.innerWidth - 180),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
              className="btn btn-quiet mc-context-item"
            onClick={() => {
              setDetailPlayer(contextMenu.player)
              setContextMenu(null)
            }}
          >
            <Info size={14} aria-hidden="true" />
            <span>查看詳細資訊</span>
          </button>
          <button
            type="button"
            className="btn btn-quiet mc-context-item"
              disabled={contextMenu.player.isBanned && !contextMenu.player.isOp}
            onClick={() => {
              const p = contextMenu.player
              setContextMenu(null)
                setConfirmRequest({
                  title: p.isOp ? `移除 ${p.name} 的 OP？` : `賦予 ${p.name} OP？`,
                description: `UUID：${p.uuid}`,
                serverName: activeServer.displayName,
                confirmLabel: p.isOp ? '執行 deop' : '執行 op',
                onConfirm: async () => {
                  const command = `${p.isOp ? 'deop' : 'op'} ${p.name}`
                  const error = await (async () => { try { await sendMinecraftCommand(activeServerId, command); return null } catch (e) { return e instanceof Error ? e.message : '指令失敗' } })()
                  if (error) appendLog('WARN', error)
                  else { appendLog('SYS', `已送出 ${command}`); window.setTimeout(() => void refreshPlayers(), 500) }
                },
              })
            }}
          >
            {contextMenu.player.isOp ? (
              <ShieldOff size={14} aria-hidden="true" />
            ) : (
              <Shield size={14} aria-hidden="true" />
            )}
            <span>{contextMenu.player.isOp ? '移除 OP (deop)' : '設為 OP (op)'}</span>
          </button>
          {contextMenu.player.online && (
            <button
              type="button"
              className="btn btn-quiet btn-danger mc-context-item"
              onClick={() => {
                const p = contextMenu.player
                setContextMenu(null)
                setConfirmRequest({
                  title: `確定要踢除 ${p.name}？`,
                  description: '玩家將立即斷線。',
                  serverName: activeServer.displayName,
                  confirmLabel: '確定踢除',
                  danger: true,
                  onConfirm: async () => {
                    try { await sendMinecraftCommand(activeServerId, `kick ${p.name}`); appendLog('SYS', `已踢除 ${p.name}`); window.setTimeout(() => void refreshPlayers(), 500) }
                    catch (error) { appendLog('WARN', error instanceof Error ? error.message : '踢除失敗') }
                  },
                })
              }}
            >
              <UserMinus size={14} aria-hidden="true" />
              <span>踢除 (kick)</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-quiet btn-danger mc-context-item"
            onClick={() => {
              const p = contextMenu.player
              setContextMenu(null)
                requestPlayerBan(p)
            }}
          >
            <Ban size={14} aria-hidden="true" />
            <span>{contextMenu.player.isBanned ? '解除封鎖 (unban)' : '封鎖 (ban)'}</span>
          </button>
        </div>
      )}

      {/* Player Detail Dialog */}
      <dialog
        ref={detailDialogRef}
        className="dialog"
        aria-labelledby="mc-player-detail-title"
        onCancel={(e) => {
          e.preventDefault()
          setDetailPlayer(null)
        }}
      >
        {detailPlayer && (
          <>
              <header className="dialog-header mc-player-detail-header">
                <div className="flex items-center gap-sm mc-player-name-row">
                <PlayerAvatar
                  name={detailPlayer.name}
                  uuid={detailPlayer.uuid}
                  platform={detailPlayer.platform}
                  size="lg"
                />
                  <div className="mc-field-box mc-detail-field" data-tone="blue">
                  <span className="mc-field-label"><User size={14} /> Name</span>
                  <div className="mc-detail-copy-row"><h2 className="dialog-title mc-mono" id="mc-player-detail-title">{detailPlayer.name}</h2>
                  <button type="button" className="btn btn-xs btn-quiet btn-square" aria-label="複製名稱" title="複製名稱" onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(detailPlayer.name)
                      setDetailCopiedName(true)
                      window.setTimeout(() => setDetailCopiedName(false), 1500)
                    } catch { /* Clipboard unavailable */ }
                  }}>
                    {detailCopiedName ? <Check size={14} /> : <Copy size={14} />}
                  </button></div>
                  </div>
                </div>
              </header>
              <div className="dialog-body mc-field-grid">
                <div className="mc-field-box mc-field-box-full mc-detail-field" data-tone="blue">
                  <span className="mc-field-label"><Fingerprint size={14} /> UUID（點擊複製）</span>
                <button
                  type="button"
                  className="btn btn-xs btn-quiet mc-mono"
                  style={{ justifyContent: 'flex-start', paddingInline: 0, minHeight: '1.25rem' }}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(detailPlayer.uuid)
                    } catch {
                      // ignore
                    }
                    setDetailCopiedUuid(true)
                    window.setTimeout(() => setDetailCopiedUuid(false), 1500)
                  }}
                >
                  {detailCopiedUuid ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    <Copy size={12} aria-hidden="true" />
                  )}
                  <span>{detailCopiedUuid ? '已複製' : detailPlayer.uuid}</span>
                </button>
                </div>
                <div className="mc-field-box mc-detail-field" data-tone="green">
                  <span className="mc-field-label"><Monitor size={14} /> Platform</span>
                  <span className="mc-field-value">{detailPlayer.platform}</span>
                </div>
                <div className="mc-field-box mc-detail-field" data-tone="purple">
                  <span className="mc-field-label"><Tag size={14} /> Version</span>
                  <span className="mc-field-value">{detailPlayer.version}</span>
                </div>
                <div className="mc-field-box mc-detail-field" data-tone={detailPlayer.online ? 'green' : 'gray'}>
                  <span className="mc-field-label"><Cable size={14} /> 連線狀態</span>
                <span className="mc-field-value">{detailPlayer.online ? '在線' : '離線'}</span>
              </div>
                <div className="mc-field-box mc-detail-field" data-tone="blue">
                  <span className="mc-field-label"><Wifi size={14} /> 延遲</span>
                <span className="mc-field-value mc-mono">
                  {detailPlayer.pingMs !== null ? `${detailPlayer.pingMs} ms` : '未知'}
                </span>
              </div>
                <div className="mc-field-box mc-detail-field" data-tone="purple">
                  <span className="mc-field-label"><Box size={14} /> 維度</span>
                <span className="mc-field-value mc-mono">{detailPlayer.dimension}</span>
              </div>
                <div className="mc-field-box mc-detail-field" data-tone="blue">
                  <span className="mc-field-label"><MapPin size={14} /> 座標</span>
                <span className="mc-field-value mc-mono mc-player-coords" title={detailPlayer.coords}>{detailPlayer.coords}</span>
              </div>
              {detailPlayer.banReason && (
                <div className="mc-field-box mc-field-box-full">
                  <span className="mc-field-label">封鎖原因</span>
                  <span className="mc-field-value">{detailPlayer.banReason}</span>
                </div>
              )}
            </div>
            <footer className="dialog-footer">
              <button type="button" className="btn btn-primary" onClick={() => setDetailPlayer(null)}>
                關閉
              </button>
            </footer>
          </>
        )}
      </dialog>

      {/* Unified Alert Confirm Dialog */}
      <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />
    </div>
  )
}
