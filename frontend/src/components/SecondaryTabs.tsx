import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  AlarmClock,
  AlignJustify,
  Archive,
  Ban,
  Box,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  FileCode2,
  Fingerprint,
  MapPin,
  Monitor,
  Pencil,
  X,
  Wifi,
  Zap,
  FolderCog,
  HardDrive,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ScanLine,
  Server,
  Layers,
  Shield,
  ShieldOff,
  Trash2,
  Upload,
  UserMinus,
  User,
} from 'lucide-react'
import { exportRowsToSafeCsv, fetchServerCatalog, type CreateServerRequest, type ServerCatalog, type ServerLoader } from '../api/client'
import { StyledDropdown } from './StyledDropdown'
import type {
  AuditLogItem,
  BackupItem,
  DatapackItem,
  ModItem,
  PlayerInfo,
  PropertyEntry,
  ScheduleItem,
  ServerRuntimeConfig,
  SettingsSubTab,
} from '../types/dashboard'
import type { ConfirmRequest } from './ConfirmDialog'
import { PlayerAvatar } from './PlayerAvatar'
import { OpBadge } from './PlayerBadges'
import { RoleBadge } from './RoleBadge'

/* ---------- Unified 6-Tab Settings Hub ---------- */
export function SettingsHubView({
  serverId,
  onRenameBackup,
  backupPreview,
  serverName,
  runtimeConfig,
  onSaveRuntimeConfig,
  properties,
  onSaveProperties,
  schedules,
  onToggleSchedule,
  onAddSchedule,
  onDeleteSchedule,
  onSaveScheduleOrder,
  onScanProfiles,
  onCreateServer,
  mods,
  datapacks,
  backups,
  onTogglePinBackup,
  onCreateBackup,
  onRequestConfirm,
}: {
  serverId: string
  onRenameBackup: (id: string, name: string) => Promise<void>
  backupPreview: boolean
  serverName: string
  runtimeConfig: ServerRuntimeConfig
  onSaveRuntimeConfig: (next: ServerRuntimeConfig) => void
  properties: PropertyEntry[]
  onSaveProperties: (next: PropertyEntry[]) => void
  schedules: ScheduleItem[]
  onToggleSchedule: (id: string) => void
  onAddSchedule: (item: Omit<ScheduleItem, 'id'>) => void
  onDeleteSchedule: (id: string) => void
  onSaveScheduleOrder: (items: ScheduleItem[]) => void
  onScanProfiles: (root: string) => Promise<number>
  onCreateServer: (request: CreateServerRequest) => Promise<number>
  mods: ModItem[]
  datapacks: DatapackItem[]
  backups: BackupItem[]
  onTogglePinBackup: (id: string) => void
  onCreateBackup: (baseName: string, format: 'zip' | 'tar.gz') => Promise<void>
  onRequestConfirm: (req: ConfirmRequest) => void
}) {
  const [subTab, setSubTab] = useState<SettingsSubTab>('server_config')

  const subTabs: { id: SettingsSubTab; label: string; Icon: typeof FolderCog }[] = [
    { id: 'server_config', label: '配置排成', Icon: FolderCog },
    { id: 'properties', label: '資產設定', Icon: FileCode2 },
    { id: 'backups', label: '備份管理', Icon: HardDrive },
  ]

  return (
    <div className="flex flex-col gap-md mc-settings-hub" data-settings-tab={subTab}>
      <section className="card">
        <header className="card-header">
          <h2 className="card-title">伺服器設定</h2>
          <p className="card-description">
            管理伺服器配置、排程、server.properties、模組、資料包與備份。
          </p>
        </header>
        <div className="card-body flex flex-wrap gap-xs mc-settings-tabs" role="tablist" aria-label="設定子分頁">
          {subTabs.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              data-tab={id}
              aria-selected={subTab === id}
              className={subTab === id ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-quiet'}
              onClick={() => setSubTab(id)}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </section>

      {subTab === 'server_config' && (
        <div className="mc-server-settings-layout">
          <ProfileScanner onScan={onScanProfiles} onCreateServer={onCreateServer}
            serverConfigPanel={<ServerConfigPanel config={runtimeConfig} onSave={onSaveRuntimeConfig} />}
            schedulesPanel={<div className="mc-server-schedule-stack"><SchedulesPanel schedules={schedules} onToggle={onToggleSchedule} onAdd={onAddSchedule}
              onDelete={onDeleteSchedule} onSaveOrder={onSaveScheduleOrder} /></div>} />
        </div>
      )}

      {subTab === 'properties' && (
        <div className="mc-assets-layout">
          <div className="mc-assets-properties"><PropertiesPanel entries={properties} onSaveEntries={onSaveProperties} /></div>
          <div className="mc-assets-mods"><ModsPanel mods={mods} /></div>
          <div className="mc-assets-datapacks"><DatapacksPanel datapacks={datapacks} /></div>
        </div>
      )}



      {subTab === 'backups' && (
        <BackupsPanel
          serverId={serverId}
          onRenameBackup={onRenameBackup}
          preview={backupPreview}
          backups={backups}
          serverName={serverName}
          onTogglePinBackup={onTogglePinBackup}
          onCreateBackup={onCreateBackup}
          onRequestConfirm={onRequestConfirm}
        />
      )}
    </div>
  )
}

function InfoHint({ text }: { text: string }) {
  return (
    <span className="mc-info-hint" tabIndex={0} role="img" aria-label={text} data-tooltip={text}>
      <AlarmClock size={15} aria-hidden="true" />
    </span>
  )
}

/* ---------- 1. Server Runtime Config ---------- */
function imageAsPngBase64(source: string | File): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    const objectUrl = source instanceof File ? URL.createObjectURL(source) : null
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = 64; canvas.height = 64
      const context = canvas.getContext('2d')
      if (!context) { if (objectUrl) URL.revokeObjectURL(objectUrl); reject(new Error('無法處理伺服器圖示')); return }
      const scale = Math.max(64 / image.naturalWidth, 64 / image.naturalHeight)
      const width = image.naturalWidth * scale, height = image.naturalHeight * scale
      context.drawImage(image, (64 - width) / 2, (64 - height) / 2, width, height)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      resolve(canvas.toDataURL('image/png').split(',')[1] ?? '')
    }
    image.onerror = () => { if (objectUrl) URL.revokeObjectURL(objectUrl); reject(new Error('圖示無法讀取')) }
    image.src = source instanceof File ? objectUrl! : source
  })
}

function minecraftWhitelistDefault(gameVersion: string): boolean {
  const match = /^(\d+)\.(\d+)/.exec(gameVersion)
  if (!match) return false
  const major = Number(match[1]), minor = Number(match[2])
  return major > 26 || (major === 26 && minor >= 3)
}

function ProfileScanner({ onScan, onCreateServer, serverConfigPanel, schedulesPanel }: {
  onScan: (root: string) => Promise<number>
  onCreateServer: (request: CreateServerRequest) => Promise<number>
  serverConfigPanel: ReactNode
  schedulesPanel: ReactNode
}) {
  const [root, setRoot] = useState(() => { try { return localStorage.getItem('mc-profile-parent') ?? '' } catch { return '' } })
  const [scanMessage, setScanMessage] = useState('')
  const [createMessage, setCreateMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [requiredHint, setRequiredHint] = useState(false)
  const [createBusy, setCreateBusy] = useState(false)
  const [catalog, setCatalog] = useState<ServerCatalog | null>(null)
  const [catalogError, setCatalogError] = useState('')
  const [directoryName, setDirectoryName] = useState('')
  const [loader, setLoader] = useState<ServerLoader>('vanilla')
  const [gameVersion, setGameVersion] = useState('')
  const [javaPath, setJavaPath] = useState('java')
  const [minRamGb, setMinRamGb] = useState(1)
  const [maxRamGb, setMaxRamGb] = useState(4)
  const [eulaAccepted, setEulaAccepted] = useState(false)
  const [whitelistEnabled, setWhitelistEnabled] = useState(false)
  const [whitelistTouched, setWhitelistTouched] = useState(false)
  const [whitelistPlayers, setWhitelistPlayers] = useState('')
  const iconChoices = [
    { id: 'grass', label: '草方塊', src: '/server-icons/grass-block.png' },
    { id: 'bedrock', label: '基岩', src: '/server-icons/bedrock.png' },
    { id: 'diamond-pickaxe', label: '鑽石鎬', src: '/server-icons/diamond-pickaxe.png' },
    { id: 'diamond', label: '鑽石', src: '/server-icons/diamond.png' },
    { id: 'creeper', label: '苦力怕', src: '/server-icons/creeper.png' },
    { id: 'diamond-block', label: '鑽石方塊', src: '/server-icons/diamond-block.png' },
    { id: 'tnt', label: 'TNT', src: '/server-icons/tnt.png' },
  ]
  const [selectedIcon, setSelectedIcon] = useState('grass')
  const [uploadedIcon, setUploadedIcon] = useState<{ preview: string; pngBase64: string } | null>(null)
  const options = catalog?.[loader] ?? []
  useEffect(() => {
    if (catalog) return
    void fetchServerCatalog().then((result) => {
      setCatalog(result)
      if (result.vanilla[0]) setGameVersion(result.vanilla[0].game)
    }).catch((error) => setCatalogError(error instanceof Error ? error.message : '版本清單載入失敗'))
  }, [catalog])
  useEffect(() => {
    const compatible = options.find((option) => option.game === gameVersion) ?? options[0]
    if (compatible && compatible.game !== gameVersion) setGameVersion(compatible.game)
  }, [loader, catalog])
  useEffect(() => {
    if (!whitelistTouched && gameVersion) setWhitelistEnabled(minecraftWhitelistDefault(gameVersion))
  }, [gameVersion, whitelistTouched])
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!root.trim() || !directoryName.trim() || !gameVersion || !eulaAccepted || createBusy || minRamGb < 1 || maxRamGb < minRamGb || maxRamGb > 512) return
    const lines = whitelistPlayers.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    const option = options.find((item) => item.game === gameVersion)
    setCreateBusy(true); setCreateMessage('正在下載並建立伺服器…')
    try {
      const icon = uploadedIcon?.pngBase64 ?? await imageAsPngBase64(iconChoices.find((item) => item.id === selectedIcon)?.src ?? iconChoices[0].src)
      const count = await onCreateServer({ parentDir: root.trim(), directoryName: directoryName.trim(), loader,
        gameVersion, loaderVersion: option?.loader || undefined, javaPath: javaPath.trim() || 'java', eulaAccepted,
        minRamGb, maxRamGb,
        whitelistEnabled, whitelistPlayers: lines, iconPngBase64: icon })
      try { localStorage.setItem('mc-profile-parent', root.trim()) } catch { /* storage unavailable */ }
      setCreateMessage(`伺服器已建立並加入清單（目前找到 ${count} 個配置）。`)
      setDirectoryName(''); setEulaAccepted(false); setWhitelistPlayers(''); setUploadedIcon(null); setSelectedIcon('grass')
      setWhitelistTouched(false); setWhitelistEnabled(minecraftWhitelistDefault(gameVersion))
    } catch (error) { setCreateMessage(error instanceof Error ? error.message : '建立伺服器失敗') }
    finally { setCreateBusy(false) }
  }
  return <div className="mc-profile-tools-grid">
    <div className="mc-server-config-stack">
      <section className="card mc-profile-scanner">
      <header className="card-header"><h3 className="card-title flex items-center gap-xs"><ScanLine size={18} /> 配置目錄掃描</h3></header>
      <form noValidate className="card-body flex flex-col gap-xs" onSubmit={async (event) => {
        event.preventDefault()
        if (!root.trim()) { setRequiredHint(true); return }
        setBusy(true)
        try {
          const count = await onScan(root.trim())
          try { localStorage.setItem('mc-profile-parent', root.trim()) } catch { /* storage unavailable */ }
          setScanMessage(`找到 ${count} 個配置，請從左上角選擇。`)
        } catch (error) { setScanMessage(error instanceof Error ? error.message : '掃描失敗') }
        finally { setBusy(false) }
      }}>
        <label className="text-sm mc-required-field">配置所在目錄
          <input className="input mc-mono" value={root} aria-invalid={requiredHint || undefined}
            onChange={(event) => { setRoot(event.target.value); setRequiredHint(false) }} placeholder="C:\\SERVER" required />
          {requiredHint && <span className="mc-required-tooltip" role="alert"><AlertTriangle size={16} /> 請填寫這個欄位。</span>}
        </label>
      <div className="mc-scan-action-row">
        <button type="submit" className="btn btn-xs mc-scan-button" disabled={busy}>{busy ? '掃描中' : '掃描目錄'}</button>
        <InfoHint text="僅掃描此目錄下一層內含 server.properties 的伺服器配置。" />
      </div>
        {scanMessage && <p role="status" className="mc-field-notice">{scanMessage}</p>}
      </form>
      </section>
      {serverConfigPanel}
    </div>
    <section className="card mc-server-creator">
      <header className="card-header"><h3 className="card-title flex items-center gap-xs mc-server-creator-title"><Server size={18} /> 建立伺服器</h3></header>
      <form className="card-body flex flex-col gap-sm mc-create-server-form" onSubmit={create}>
        <label className="text-sm">伺服器父目錄
          <input className="input mc-mono" value={root} onChange={(event) => setRoot(event.target.value)} placeholder="C:\\SERVER" required />
        </label>
        <label className="text-sm">新資料夾名稱
          <input className="input mc-mono" value={directoryName} onChange={(event) => setDirectoryName(event.target.value)} placeholder="例如 survival" required />
        </label>
        <div className="mc-properties-grid">
          <label className="text-sm">核心
            <span className="mc-create-select"><StyledDropdown className="input" value={loader} onChange={(next) => setLoader(next as ServerLoader)} options={[
              { value: 'vanilla', label: '原版' }, { value: 'fabric', label: 'Fabric' }, { value: 'forge', label: 'Forge' },
              { value: 'neoforge', label: 'NeoForge' }, { value: 'quilt', label: 'Quilt' },
            ]} /></span>
          </label>
          <label className="text-sm">Minecraft 版本
            <span className="mc-create-select"><StyledDropdown className="input mc-mono" value={gameVersion} onChange={setGameVersion} disabled={!catalog || !options.length}
              options={options.map((option) => ({ value: option.game, label: option.game }))} /></span>
          </label>
        </div>
        {loader !== 'vanilla' && <p className="text-xs mc-muted">{options.find((option) => option.game === gameVersion)?.loader
          ? `將安裝相容的 ${loader} 穩定版：${options.find((option) => option.game === gameVersion)?.loader}`
          : `將自動選擇相容 Minecraft ${gameVersion} 的最新穩定版 ${loader}。`}</p>}
        <fieldset className="mc-create-memory">
          <legend className="text-sm">初始記憶體配置</legend>
          <div className="mc-properties-grid">
            <label className="text-sm">最小記憶體（-Xms，GB）
              <input className="input mc-mono" type="number" min={1} max={512} value={minRamGb} onChange={(event) => setMinRamGb(Number(event.target.value))} />
            </label>
            <label className="text-sm">最大記憶體（-Xmx，GB）
              <input className="input mc-mono" type="number" min={1} max={512} value={maxRamGb} onChange={(event) => setMaxRamGb(Number(event.target.value))} />
            </label>
          </div>
          <p className="text-xs mc-muted">建立後會套用至這個伺服器的啟動配置，可在「伺服器配置」再調整。</p>
          {(minRamGb < 1 || maxRamGb < minRamGb || maxRamGb > 512) && <p className="text-xs" role="alert">記憶體範圍需為 1–512 GB，且最大值必須大於或等於最小值。</p>}
        </fieldset>
        <fieldset className="mc-server-icon-picker">
          <legend className="text-sm">伺服器圖示</legend>
          <div className="mc-server-icon-grid">
            {iconChoices.map((choice) => <button type="button" key={choice.id} className="mc-server-icon-option" aria-pressed={!uploadedIcon && selectedIcon === choice.id}
              aria-label={choice.label} title={choice.label}
              onClick={() => { setSelectedIcon(choice.id); setUploadedIcon(null) }}>
              <img src={choice.src} alt="" />
            </button>)}
            <label className="mc-server-icon-option mc-server-icon-upload" data-selected={Boolean(uploadedIcon)} aria-label="上傳伺服器圖示" title="上傳圖示">
              {uploadedIcon ? <img src={uploadedIcon.preview} alt="上傳圖示預覽" /> : <Upload size={24} aria-hidden="true" />}
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (event) => {
                const file = event.target.files?.[0]
                if (!file) return
                try {
                  const pngBase64 = await imageAsPngBase64(file)
                  setUploadedIcon({ preview: `data:image/png;base64,${pngBase64}`, pngBase64 })
                } catch (error) { setCreateMessage(error instanceof Error ? error.message : '圖示讀取失敗') }
                event.target.value = ''
              }} />
            </label>
          </div>
          <p className="text-xs mc-muted">圖示會裁切置中並轉為 64×64 PNG。</p>
        </fieldset>
        <fieldset className="mc-create-whitelist">
          <legend className="text-sm">白名單</legend>
          <label className="flex items-center gap-xs text-sm"><input type="checkbox" checked={whitelistEnabled} onChange={(event) => { setWhitelistTouched(true); setWhitelistEnabled(event.target.checked) }} /> 建立時啟用白名單</label>
          <div className="mc-hint-row"><span className="text-xs mc-muted">預設依 Minecraft 版本設定</span><InfoHint text="Minecraft 26.3 以上預設開啟白名單；較舊版本預設關閉。你可以自行切換。" /></div>
          {whitelistEnabled && <label className="text-sm">玩家 ID 或 UUID（每行一位）
            <textarea className="input mc-mono" rows={3} value={whitelistPlayers} onChange={(event) => setWhitelistPlayers(event.target.value)} placeholder={'Steve\n00000000-0000-0000-0000-000000000000'} />
          </label>}
        </fieldset>
        <label className="text-sm">Java 執行檔路徑
          <input className="input mc-mono" value={javaPath} onChange={(event) => setJavaPath(event.target.value)} placeholder="java 或完整路徑" />
        </label>
        <div className="flex flex-wrap items-center gap-xs text-sm">
          <label className="flex items-center gap-xs"><input type="checkbox" checked={eulaAccepted} onChange={(event) => setEulaAccepted(event.target.checked)} />我已閱讀並同意 Minecraft EULA</label>
          <a href="https://aka.ms/MinecraftEULA" target="_blank" rel="noreferrer">查看 EULA</a>
        </div>
        {catalogError && <p className="text-xs" role="alert">{catalogError}</p>}
        {createMessage && <p className="mc-field-notice" role="status">{createMessage}</p>}
        <button type="submit" className="btn btn-sm btn-primary" disabled={createBusy || !catalog || !eulaAccepted || minRamGb < 1 || maxRamGb < minRamGb || maxRamGb > 512}>{createBusy ? '建立中…' : '下載並建立'}</button>
      </form>
    </section>
    {schedulesPanel}
  </div>
}

function ServerConfigPanel({
  config,
  onSave,
}: {
  config: ServerRuntimeConfig
  onSave: (next: ServerRuntimeConfig) => void
}) {
  const [draft, setDraft] = useState<ServerRuntimeConfig>(config)
  const [dirty, setDirty] = useState(false)
  useEffect(() => { setDraft(config); setDirty(false) }, [config])

  const update = <K extends keyof ServerRuntimeConfig>(
    key: K,
    value: ServerRuntimeConfig[K],
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }))
    setDirty(true)
  }

  const invalidRam = draft.minRamGb <= 0 || draft.maxRamGb < draft.minRamGb

  return (
    <div className="flex flex-col gap-md">
      <section className="card" id="server-config-section">
        <header className="card-header">
          <button type="button" className="btn btn-xs mc-config-entry"
            onClick={() => document.getElementById('server-config-section')?.scrollIntoView({ behavior: 'smooth' })}>
            <FolderCog size={14} /> 伺服器配置
          </button>
        </header>
          <div className="card-body mc-properties-grid mc-config-grid">
          <label className="mc-item-card">
            <strong className="text-sm">伺服器根目錄</strong>
            <span className="text-xs mc-muted">儲存 world、mods、datapacks 與設定檔的目錄路徑（須通過白名單校驗）</span>
            <input
              type="text"
              className="input mc-mono"
              value={draft.rootDir}
              onChange={(e) => update('rootDir', e.target.value)}
            />
          </label>

          <div className="mc-item-list mc-config-pair">
            <label className="mc-item-card">
              <strong className="text-sm">最小記憶體 (-Xms, GB)</strong>
              <input
                type="number"
                min={1}
                max={256}
                className="input mc-mono"
                value={draft.minRamGb}
                onChange={(e) => update('minRamGb', Number(e.target.value) || 0)}
              />
            </label>
            <label className="mc-item-card">
              <strong className="text-sm">最大記憶體 (-Xmx, GB)</strong>
              <input
                type="number"
                min={1}
                max={256}
                className="input mc-mono"
                value={draft.maxRamGb}
                onChange={(e) => update('maxRamGb', Number(e.target.value) || 0)}
              />
            </label>
          </div>
          {invalidRam && (
            <span className="text-xs" style={{ color: 'var(--status-danger)' }}>
              最大記憶體須大於或等於最小記憶體，且兩者皆須大於 0 GB。
            </span>
          )}

          <label className="mc-item-card">
            <strong className="text-sm">Java 執行檔路徑</strong>
            <input
              type="text"
              className="input mc-mono"
              value={draft.javaPath}
              onChange={(e) => update('javaPath', e.target.value)}
            />
          </label>

          <label className="mc-item-card mc-config-jar">
            <strong className="text-sm">伺服器核心 JAR 檔名</strong>
            <input
              type="text"
              className="input mc-mono"
              value={draft.serverJar}
              onChange={(e) => update('serverJar', e.target.value)}
            />
          </label>

          <label className="mc-item-card mc-config-jvm">
            <strong className="text-sm">額外 JVM 參數</strong>
            <textarea
              className="input mc-mono"
              rows={3}
              value={draft.jvmArgs}
              onChange={(e) => update('jvmArgs', e.target.value)}
            />
          </label>
        </div>
      </section>

      {dirty && (
        <div className="mc-sticky-save">
          <span className="text-sm">伺服器配置有未儲存變更，下次啟動時套用。</span>
          <div className="mc-badge-row">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setDraft(config)
                setDirty(false)
              }}
            >
              放棄變更
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={invalidRam}
              onClick={() => {
                onSave(draft)
                setDirty(false)
              }}
            >
              <Save size={14} aria-hidden="true" />
              <span>儲存配置</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/* ---------- 2. server.properties (Top-to-Bottom Single Column) ---------- */
function PropertiesPanel({
  entries,
  onSaveEntries,
}: {
  entries: PropertyEntry[]
  onSaveEntries: (next: PropertyEntry[]) => void
}) {
  const [mode, setMode] = useState<'form' | 'raw'>('form')
  const [draft, setDraft] = useState<PropertyEntry[]>(entries)
  const [rawText, setRawText] = useState(() =>
    entries.map((e) => `${e.key}=${e.value}`).join('\n'),
  )
  const [rawError, setRawError] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)

  const restartPending = useMemo(() => {
    const values = mode === 'raw'
      ? new Map(rawText.split('\n').flatMap((line) => {
          const trimmed = line.trim()
          const separator = trimmed.indexOf('=')
          return !trimmed || trimmed.startsWith('#') || separator < 0
            ? [] : [[trimmed.slice(0, separator).trim(), trimmed.slice(separator + 1)] as const]
        }))
      : new Map(draft.map((entry) => [entry.key, entry.value]))
    return entries.some((entry) => entry.needsRestart && values.get(entry.key) !== entry.value)
  }, [mode, rawText, draft, entries])

  const handleFieldChange = (key: string, value: string) => {
    setDraft((prev) => prev.map((e) => (e.key === key ? { ...e, value } : e)))
    setDirty(true)
  }

  const handleRawChange = (val: string) => {
    setRawText(val)
    setDirty(true)
    const seen = new Set<string>()
    for (const line of val.split('\n')) {
      const t = line.trim()
      if (!t || t.startsWith('#')) continue
      const idx = t.indexOf('=')
      if (idx === -1) continue
      const key = t.slice(0, idx).trim()
      if (seen.has(key)) {
        setRawError(`偵測到重複的設定鍵：${key}`)
        return
      }
      seen.add(key)
    }
    setRawError(null)
  }

  const handleSave = () => {
    if (mode === 'raw' && rawError) return
    onSaveEntries(draft)
    setDirty(false)
  }

  const handleDiscard = () => {
    setDraft(entries)
    setRawText(entries.map((e) => `${e.key}=${e.value}`).join('\n'))
    setRawError(null)
    setDirty(false)
  }

  return (
    <div className="flex flex-col gap-md">
      <section className="card">
        <header className="card-header">
          <div className="flex flex-wrap items-center justify-between gap-sm">
            <div>
              <div className="mc-properties-heading">
              <h3 className="card-title flex items-center gap-xs">
                <FileCode2 size={18} aria-hidden="true" />
                server.properties 設定檔
              </h3>
              {mode === 'raw' && restartPending && <span className="mc-restart-hint" tabIndex={0}
                aria-label="需重啟以採用" data-tooltip="需重啟以採用"><Zap size={18} aria-hidden="true" /></span>}
              </div>
            </div>
            <div className="mc-badge-row">
              <button
                type="button"
                className={mode === 'form' ? 'btn btn-xs btn-primary' : 'btn btn-xs btn-quiet'}
                onClick={() => setMode('form')}
              >
                表單模式
              </button>
              <button
                type="button"
                className={mode === 'raw' ? 'btn btn-xs btn-primary' : 'btn btn-xs btn-quiet'}
                onClick={() => {
                  setRawText(draft.map((e) => `${e.key}=${e.value}`).join('\n'))
                  setMode('raw')
                }}
              >
                原始檔模式
              </button>
            </div>
          </div>
        </header>
        <div className="card-body">
          {mode === 'form' ? (
              <div className="mc-properties-grid">
              {draft.map((entry) => (
                <label key={entry.key} className="mc-item-card">
                  <div className="mc-badge-row">
                    <strong className="mc-mono text-sm">{entry.key}</strong>
                    {entries.find((original) => original.key === entry.key)?.value !== entry.value &&
                      <span className="mc-restart-hint" tabIndex={0} aria-label="設定已變更"
                        data-tooltip={entry.needsRestart ? '需重啟以採用' : '設定已變更'}><Zap size={16} aria-hidden="true" /></span>}
                    {entry.criticalConnection && (
                      <span
                        className="badge"
                        style={{
                          color: 'var(--status-warning)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.2rem',
                        }}
                      >
                        <AlertTriangle size={11} aria-hidden="true" />
                        改動後可能失聯
                      </span>
                    )}
                  </div>
                  {entry.description && (
                    <span className="text-xs mc-muted">{entry.description}</span>
                  )}
                  <input
                    type="text"
                    className="input mc-mono"
                    value={entry.value}
                    onChange={(e) => handleFieldChange(entry.key, e.target.value)}
                  />
                </label>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-xs">
              <textarea
                className="input mc-mono mc-properties-raw-text"
                rows={Math.max(14, rawText.split(/\r?\n/).length)}
                wrap="off"
                value={rawText}
                onChange={(e) => handleRawChange(e.target.value)}
              />
              {rawError && (
                <span className="text-xs" style={{ color: 'var(--status-danger)' }}>
                  {rawError}
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      {dirty && (
        <div className="mc-sticky-save">
          <span className="text-sm">偵測到未儲存變更，儲存前將自動備份原檔。</span>
          <div className="mc-badge-row">
            <button type="button" className="btn btn-sm" onClick={handleDiscard}>
              放棄變更
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={mode === 'raw' && Boolean(rawError)}
              onClick={handleSave}
            >
              <Save size={14} aria-hidden="true" />
              <span>備份並儲存</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/* ---------- 3. Schedules (Add / Toggle / Delete) ---------- */
function normalizeScheduleTime(value: string): string | null {
  const match = value.trim().match(/^([01]\d|2[0-3])[: ]([0-5]\d)$/)
  return match ? `${match[1]}:${match[2]}` : null
}

function ScheduleTimeFields({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [hours = '', minutes = ''] = value.split(':')
  const digits = (input: string) => input.replace(/[^0-9]/g, '').slice(0, 2)
  const padSingleDigit = (part: 'hours' | 'minutes') => {
    const current = part === 'hours' ? hours : minutes
    if (!/^\d$/.test(current)) return
    const next = `0${current}`
    onChange(part === 'hours' ? `${next}:${minutes}` : `${hours}:${next}`)
  }
  return <div className="mc-schedule-time-fields">
    <input className="input mc-mono" type="text" inputMode="numeric" aria-label="小時，24 小時制" title="24 小時制，00–23 時"
      placeholder="時" maxLength={2} required pattern="([01][0-9]|2[0-3])"
      value={hours} onChange={(event) => onChange(`${digits(event.target.value)}:${minutes}`)} onBlur={() => padSingleDigit('hours')} />
    <span aria-hidden="true">:</span>
    <input className="input mc-mono" type="text" inputMode="numeric" aria-label="分鐘"
      placeholder="分" maxLength={2} required pattern="[0-5][0-9]"
      value={minutes} onChange={(event) => onChange(`${hours}:${digits(event.target.value)}`)} onBlur={() => padSingleDigit('minutes')} />
  </div>
}

function SchedulesPanel({
  schedules,
  onToggle,
  onAdd,
  onDelete,
  onSaveOrder,
}: {
  schedules: ScheduleItem[]
  onToggle: (id: string) => void
  onAdd: (item: Omit<ScheduleItem, 'id'>) => void
  onDelete: (id: string) => void
  onSaveOrder: (items: ScheduleItem[]) => void
}) {
  const [time, setTime] = useState('')
  const [action, setAction] = useState<ScheduleItem['action']>('stop')
  const [label, setLabel] = useState('')
  const [countdownMinutes, setCountdownMinutes] = useState(5)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [draft, setDraft] = useState<ScheduleItem[] | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [timeError, setTimeError] = useState(false)
  const ordered = draft ?? [...schedules].sort((a, b) => a.time.localeCompare(b.time))
  const moveSchedule = (index: number, offset: number) => setDraft((previous) => {
    if (!previous) return previous
    const next = [...previous]
    const target = index + offset
    if (target < 0 || target >= next.length) return previous
    const item = next[index]
    next[index] = next[target]
    next[target] = item
    return next
  })
  useEffect(() => {
    if (pendingDelete === null) return
    const timer = window.setTimeout(() => setPendingDelete(null), 6000)
    const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape') setPendingDelete(null) }
    window.addEventListener('keydown', cancel)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', cancel)
    }
  }, [pendingDelete])

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault()
    const normalizedTime = normalizeScheduleTime(time)
    if (!normalizedTime) return
    onAdd({
      time: normalizedTime,
      action,
      label: label.trim() || `定時${action === 'start' ? '啟動' : '倒數關閉'}`,
      countdownMinutes: action === 'stop' ? Math.max(0, countdownMinutes) : 0,
      enabled: true,
    })
    setLabel('')
    setTime('')
  }

  const dragSchedule = (sourceId: string, targetId: string) => setDraft((previous) => {
    if (!previous || sourceId === targetId) return previous
    const from = previous.findIndex((item) => item.id === sourceId)
    const to = previous.findIndex((item) => item.id === targetId)
    if (from < 0 || to < 0) return previous
    const next = [...previous]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    return next
  })

  return (
    <section id="server-schedule-section" className="card mc-schedules-layout">
      <div className="mc-schedule-section-label">
        <button type="button" className="btn btn-xs mc-schedule-entry"
          onClick={() => document.getElementById('server-schedule-section')?.scrollIntoView({ behavior: 'smooth' })}>
          <CalendarClock size={14} /> 排程與廣播
        </button>
      </div>
      <div className="mc-schedule-pane">
        <header className="card-header mc-schedule-header">
          <div>
          <h3 className="card-title flex items-center gap-xs">
            <Plus size={18} aria-hidden="true" />
            新增開關機排程
          </h3>
          </div>
          <button type="submit" form="mc-schedule-form" className="btn btn-xs btn-primary" disabled={draft !== null}>
            <Plus size={14} aria-hidden="true" /> 新增排程
          </button>
        </header>
        <form id="mc-schedule-form" className="card-body mc-properties-grid mc-schedule-form" onSubmit={handleAdd}>
          <div className="mc-item-card">
            <span className="text-sm mc-schedule-label">執行時間</span>
            <ScheduleTimeFields value={time} onChange={setTime} />
          </div>
          <label className="mc-item-card mc-schedule-action">
            <span className="text-sm mc-schedule-label">動作</span>
            <StyledDropdown className="select" value={action} onChange={(next) => setAction(next as ScheduleItem['action'])}
              options={[{ value: 'start', label: '啟動' }, { value: 'stop', label: '倒數關閉' }]} />
          </label>
          <label className="mc-item-card">
            <span className="text-sm mc-schedule-label">倒數廣播（分鐘）</span>
            <input
              type="number"
              min={0}
              max={60}
              className="input mc-mono"
              disabled={action === 'start'}
              value={action === 'start' ? 0 : countdownMinutes}
              onChange={(e) => setCountdownMinutes(Number(e.target.value) || 0)}
            />
          </label>
          <label className="mc-item-card">
            <span className="text-sm mc-schedule-label">備註名稱</span>
            <input
              type="text"
              className="input"
              placeholder="例如：每日凌晨倒數"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </label>
        </form>
      </div>

      <div className="mc-schedule-pane">
        <header className="card-header mc-schedule-header">
          <h3 className="card-title flex items-center gap-xs">
            <CalendarClock size={18} aria-hidden="true" />
            目前排程清單（{schedules.length}）
          </h3>
          {draft === null ? (
            <button type="button" className="btn btn-xs" disabled={!schedules.length}
              onClick={() => setDraft([...schedules].sort((a, b) => a.time.localeCompare(b.time)))}>
              調整清單
            </button>
          ) : <div className="mc-badge-row mc-schedule-edit-actions">
            <button type="button" className="btn btn-xs btn-quiet" onClick={() => setDraft(null)}>取消</button>
            <button type="button" className="btn btn-xs btn-primary" onClick={() => {
              if (draft.some((item) => !normalizeScheduleTime(item.time))) {
                setTimeError(true)
                return
              }
              onSaveOrder(draft.map((item) => ({ ...item, time: normalizeScheduleTime(item.time)! }))
                .sort((a, b) => a.time.localeCompare(b.time)))
              setTimeError(false)
              setDraft(null)
            }}><Save size={13} /> 儲存</button>
          </div>}
        </header>
        <div className={draft !== null ? 'card-body mc-item-list-single mc-schedule-list is-editing' : 'card-body mc-item-list-single mc-schedule-list'}
          onPointerMove={(event) => {
            if (!draggingId || !event.currentTarget.hasPointerCapture(event.pointerId)) return
            const cards = event.currentTarget.querySelectorAll<HTMLElement>('[data-schedule-id]')
            let targetId: string | undefined
            let distance = Infinity
            cards.forEach((card) => {
              const rect = card.getBoundingClientRect()
              const delta = Math.abs(event.clientY - (rect.top + rect.height / 2))
              if (delta < distance) { targetId = card.dataset.scheduleId; distance = delta }
            })
            if (targetId) dragSchedule(draggingId, targetId)
          }}
          onPointerUp={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
            setDraggingId(null)
          }}
          onLostPointerCapture={() => setDraggingId(null)}>
          {draft !== null && timeError && <p role="alert" className="mc-field-notice">請輸入有效的 24 小時制時間，例如 06:30。</p>}
          {schedules.length === 0 && (
            <p className="text-sm mc-muted m-0">尚未設定排程，請使用新增排程表單。</p>
          )}
          {ordered.map((s, index) => (
            <article key={s.id} className="mc-item-card" data-schedule-id={s.id} data-dragging={draggingId === s.id}>
              {draft !== null && <div className="mc-schedule-move">
                <button type="button" className="btn btn-xs btn-quiet btn-square mc-schedule-drag"
                  aria-label={`拖曳排序 ${s.label}`} title="拖曳排序，或使用上下方向鍵"
                  onPointerDown={(event) => {
                    if (event.button !== 0) return
                    event.preventDefault()
                    const list = event.currentTarget.closest<HTMLElement>('.mc-schedule-list')
                    if (!list) return
                    list.setPointerCapture(event.pointerId)
                    setDraggingId(s.id)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                      event.preventDefault()
                      moveSchedule(index, event.key === 'ArrowUp' ? -1 : 1)
                    }
                  }}><AlignJustify size={18} aria-hidden="true" /></button>
              </div>}
              <div className="mc-item-card-head">
                <div className="flex flex-col gap-xs mc-schedule-summary">
                  <span className="mc-mono text-sm flex items-center gap-xs">
                    <Clock size={13} aria-hidden="true" />
                    {s.time}
                  </span>
                  <h4 className="mc-item-card-title mc-schedule-name">{s.label}</h4>
                  {s.action === 'stop' && <div className="mc-item-card-meta mc-schedule-countdown">
                    <span>倒數廣播：提前 {s.countdownMinutes} 分鐘</span>
                  </div>}
                </div>
                <div className="mc-schedule-card-controls">
                  <span className="badge mc-state-badge" data-state={s.action === 'stop' ? 'countdown' : 'start'}>
                    {s.action === 'stop' ? '倒數關閉' : '啟動'}
                  </span>
                  {draft === null && <>
                    <button type="button" className={s.enabled ? 'btn btn-xs btn-primary' : 'btn btn-xs'}
                      data-enabled={s.enabled} onClick={() => onToggle(s.id)}>
                      {s.enabled ? '已啟用' : '已停用'}
                    </button>
                    <button type="button" className="btn btn-xs btn-danger" onClick={() => {
                      if (pendingDelete === s.id) {
                        setPendingDelete(null)
                        onDelete(s.id)
                      } else setPendingDelete(s.id)
                    }}>
                      <Trash2 size={12} aria-hidden="true" />
                      {pendingDelete === s.id ? '再次點擊確認' : '刪除'}
                    </button>
                  </>}
                </div>
              </div>
              {draft !== null ? <div className="mc-item-card-actions">
                <ScheduleTimeFields value={s.time} onChange={(value) =>
                  setDraft((previous) => previous?.map((item) => item.id === s.id ? { ...item, time: value } : item) ?? null)} />
              </div> : null}
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ---------- 4. Mods ---------- */
function ModsPanel({ mods }: { mods: ModItem[] }) {
  return (
    <section className="card">
      <header className="card-header">
        <h3 className="card-title flex items-center gap-xs">
          <Box size={18} aria-hidden="true" />
          模組 (Mods)
        </h3>
      </header>
      <div className="card-body mc-item-list">
        {mods.map((m) => (
          <article key={m.id} className="mc-item-card">
            <div className="mc-item-card-head">
              <div className="flex flex-col gap-xs" style={{ minWidth: 0 }}>
                <h4 className="mc-item-card-title">{m.name}</h4>
                <span className="mc-mono text-xs mc-muted">{m.fileName}</span>
              </div>
              <span className="badge mc-state-badge" data-state={m.enabled ? 'enabled' : 'disabled'}>{m.enabled ? '啟用' : '停用'}</span>
            </div>
            <p className="text-sm mc-muted m-0">{m.description}</p>
            <div className="mc-item-card-meta">
              <span className="badge">{m.loader}</span>
              <span className="mc-mono">版本：{m.version}</span>
              <span>大小：{m.sizeLabel}</span>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

/* ---------- 5. Datapacks ---------- */
function DatapacksPanel({ datapacks }: { datapacks: DatapackItem[] }) {
  return (
    <section className="card">
      <header className="card-header">
        <h3 className="card-title flex items-center gap-xs">
          <Archive size={18} aria-hidden="true" />
          資料包 (Datapacks)
        </h3>
      </header>
      <div className="card-body mc-item-list">
        {datapacks.map((d) => (
          <article key={d.id} className="mc-item-card">
            <div className="mc-item-card-head">
              <h4 className="mc-item-card-title mc-mono">{d.name}</h4>
            </div>
            <p className="text-sm mc-muted m-0">{d.reason}</p>
            <div className="mc-item-card-actions">
                <span className="badge mc-apply-badge" data-apply={d.requiresRestart ? 'restart' : 'hot'}>{d.requiresRestart ? '需重啟' : '熱加載'}</span>
              {!d.requiresRestart ? (
                <button type="button" className="btn btn-xs">
                  <RefreshCw size={12} aria-hidden="true" />
                  <span>一鍵刷新</span>
                </button>
              ) : (
                <span className="text-xs mc-muted">重啟後生效</span>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

/* ---------- 6. Backups ---------- */
function BackupsPanel({
  serverId,
  onRenameBackup,
  backups,
  serverName,
  onTogglePinBackup,
  onCreateBackup,
  onRequestConfirm,
}: {
  serverId: string
  onRenameBackup: (id: string, name: string) => Promise<void>
  preview: boolean
  backups: BackupItem[]
  serverName: string
  onTogglePinBackup: (id: string) => void
  onCreateBackup: (baseName: string, format: 'zip' | 'tar.gz') => Promise<void>
  onRequestConfirm: (req: ConfirmRequest) => void
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [nameDraft, setNameDraft] = useState('')
  const [renameError, setRenameError] = useState('')
  const [saving, setSaving] = useState(false)
  const now = new Date()
  const dateStamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
  const defaultBackupName = `${serverId}_${dateStamp}`
  const saveName = async (id: string) => {
    setSaving(true)
    setRenameError('')
    try {
      await onRenameBackup(id, nameDraft.trim())
      setEditingId(null)
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : '改名失敗')
    } finally { setSaving(false) }
  }

  return (
    <section className="card">
      <header className="card-header">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <div>
            <h3 className="card-title flex items-center gap-xs mc-backup-label">
              <HardDrive size={18} aria-hidden="true" />
              備份管理
            </h3>
            <p className="card-description">
              僅備份 server.properties 的 level-name 指定世界目錄；運行中會執行 save-off → save-all flush → save-on。
            </p>
          </div>
          <div className="mc-badge-row">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() =>
                onRequestConfirm({
                  title: '立即建立手動備份？',
                    description: '將執行存檔與壓縮備份。',
                    backupBaseName: defaultBackupName,
                  serverName,
                  confirmLabel: '開始備份',
                  onConfirm: async (_reason, format) => {
                    await onCreateBackup(defaultBackupName, format ?? 'zip')
                  },
                })
              }
            >
              <HardDrive size={14} aria-hidden="true" />
              <span>手動備份</span>
            </button>
          </div>
        </div>
      </header>
      <div className="card-body mc-item-list">
        {backups.map((b) => (
            <article key={b.id} className={b.pinned ? 'mc-item-card mc-pinned-card' : 'mc-item-card'}>
              {b.pinned && <span className="mc-pin-indicator" data-tooltip="已釘選" aria-label="已釘選" tabIndex={0}><Pin size={15} /></span>}
            <div className="mc-item-card-head">
                {editingId === b.id ? (
                  <form className="flex items-center gap-xs" onSubmit={(e) => { e.preventDefault(); void saveName(b.id) }}>
                    <input className="input mc-mono" aria-label="備份檔名" value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} autoFocus />
                    <button type="submit" className="btn btn-xs btn-square" disabled={saving} aria-label="儲存檔名"><Save size={14} /></button>
                    <button type="button" className="btn btn-xs btn-square" onClick={() => setEditingId(null)} aria-label="取消改名"><X size={14} /></button>
                  </form>
                ) : <h4 className="mc-item-card-title mc-mono text-sm">{b.fileName}</h4>}
              <div className="mc-badge-row">
              </div>
              {editingId === b.id && renameError && <span className="text-sm" role="alert">{renameError}</span>}
            </div>
            <div className="mc-item-card-meta">
              <span className="mc-mono">{b.createdAt}</span>
              <span>
                {b.daysAgo === null
                  ? '尚未備份'
                  : b.daysAgo === 0
                    ? '0 天（今天）'
                    : `過去 ${b.daysAgo} 天`}
              </span>
              <span>{b.sizeLabel}</span>
            </div>
            <div className="mc-item-card-actions">
                  <span className="badge mc-result-badge" data-result={b.status}>{b.status}</span>
                <button type="button" className="btn btn-xs btn-quiet" onClick={() => {
                  setEditingId(b.id); setNameDraft(b.fileName); setRenameError('')
                }}><Pencil size={12} /> 改名</button>
              <button
                type="button"
                className="btn btn-xs btn-quiet"
                onClick={() => onTogglePinBackup(b.id)}
              >
                {b.pinned ? (
                  <PinOff size={12} aria-hidden="true" />
                ) : (
                  <Pin size={12} aria-hidden="true" />
                )}
                <span>{b.pinned ? '取消釘選' : '釘選'}</span>
              </button>
              <button
                type="button"
                className="btn btn-xs btn-danger"
                onClick={() =>
                  onRequestConfirm({
                    title: '確定要還原這份備份？',
                    description: `將驗證 Zip Slip 防護後覆蓋現有世界檔案：${b.fileName}`,
                    serverName,
                    confirmLabel: '確認還原',
                    danger: true,
                    requireTypedServerName: true,
                    onConfirm: () => {},
                  })
                }
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>還原</span>
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

/* ---------- Players ---------- */
const playerDimensions = [
  { id: 'overworld', label: '主世界' },
  { id: 'the_nether', label: '地獄' },
  { id: 'the_end', label: '終界' },
] as const

function normalizePlayerDimension(value: string): string | null {
  const normalized = value.trim().toLowerCase().replace(/^minecraft:/, '')
  if (['overworld', 'world', '主世界'].includes(normalized)) return 'overworld'
  if (['the_nether', 'nether', 'world_nether', '地獄'].includes(normalized)) return 'the_nether'
  if (['the_end', 'end', 'world_the_end', '終界'].includes(normalized)) return 'the_end'
  return null
}

export function PlayersView({
  onBanToggle,
  players,
  serverName,
  onRequestConfirm,
  onSelectPlayer,
  onRefresh,
  refreshing,
}: {
  onBanToggle: (p: PlayerInfo) => void
  players: PlayerInfo[]
  serverName: string
  onRequestConfirm: (req: ConfirmRequest) => void
  onSelectPlayer: (p: PlayerInfo) => void
  onRefresh: () => void
  refreshing: boolean
}) {
  const [filter, setFilter] = useState<'online' | 'all' | 'banned'>('online')
  const bannedCount = players.filter((p) => p.isBanned).length
  const previousBannedCount = useRef(bannedCount)
  useEffect(() => {
    if (bannedCount > previousBannedCount.current) setFilter('banned')
    else if (bannedCount < previousBannedCount.current) setFilter('all')
    previousBannedCount.current = bannedCount
  }, [bannedCount])
  const [copiedUuid, setCopiedUuid] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [showDimensions, setShowDimensions] = useState(false)
  const [dimension, setDimension] = useState<string | null>(null)

  const matchingPlayers = useMemo(() => {
    const query = search.trim().toLowerCase()
    return players.filter((p) => {
      if (filter === 'online' && (!p.online || p.isBanned)) return false
      if (filter === 'banned' && !p.isBanned) return false
      return !query || p.name.toLowerCase().includes(query) || p.uuid.toLowerCase().includes(query)
    })
  }, [players, filter, search])
  const dimensions = useMemo(() => {
    return playerDimensions.map((entry) => ({
      ...entry,
      count: matchingPlayers.filter((player) => normalizePlayerDimension(player.dimension) === entry.id).length,
    }))
  }, [matchingPlayers])
  const list = useMemo(() => dimension === null ? matchingPlayers
    : matchingPlayers.filter((p) => normalizePlayerDimension(p.dimension) === dimension), [matchingPlayers, dimension])
  const allExpanded = list.length > 0 && list.every((p) => expanded.has(p.uuid))
  const togglePlayer = (uuid: string) => setExpanded((previous) => {
    const next = new Set(previous)
    if (next.has(uuid)) next.delete(uuid)
    else next.add(uuid)
    return next
  })
  const toggleAll = () => setExpanded((previous) => {
    const next = new Set(previous)
    for (const player of list) {
      if (allExpanded) next.delete(player.uuid)
      else next.add(player.uuid)
    }
    return next
  })

  const copyUuid = async (uuid: string) => {
    try {
      await navigator.clipboard.writeText(uuid)
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
    setCopiedUuid(uuid)
    window.setTimeout(() => setCopiedUuid((prev) => (prev === uuid ? null : prev)), 1500)
  }

  return (
    <section className="card">
      <header className="card-header">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <div>
            <h2 className="card-title">玩家管理（Java &amp; Bedrock）</h2>
            <p className="card-description">
              以 UUID 作為唯一識別主鍵；無橋接時維度／座標／延遲自動退回「未知」。
            </p>
          </div>
          <div className="mc-badge-row">
            <button type="button" className="btn btn-xs" onClick={onRefresh} disabled={refreshing}>
              {refreshing ? '刷新中' : '手動刷新'}
            </button>
            <button
              type="button"
              className={filter === 'online' ? 'btn btn-xs btn-primary' : 'btn btn-xs btn-quiet'}
              onClick={() => setFilter('online')}
            >
              在線
            </button>
            <button
              type="button"
              className={filter === 'all' ? 'btn btn-xs btn-primary' : 'btn btn-xs btn-quiet'}
              onClick={() => setFilter('all')}
            >
              全部玩家
            </button>
            <button
              type="button"
              className={filter === 'banned' ? 'btn btn-xs btn-primary' : 'btn btn-xs btn-quiet'}
              onClick={() => setFilter('banned')}
            >
              已封鎖
            </button>
          </div>
        </div>
      </header>
      <div className="mc-player-toolbar">
        <label className="mc-player-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="搜尋 Name 或 UUID" aria-label="搜尋玩家名稱或 UUID"
            value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <button type="button" className="btn btn-xs" onClick={toggleAll} disabled={!list.length}>
          {allExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          {allExpanded ? '全部收合' : '全部展開'}
        </button>
        <button type="button" className="btn btn-xs" aria-expanded={showDimensions}
          onClick={() => setShowDimensions((value) => !value)}>
          <Layers size={14} /> 維度玩家
        </button>
      </div>
      {showDimensions && <div className="mc-dimension-options">
        <button type="button" className={dimension === null ? 'btn btn-xs btn-primary' : 'btn btn-xs btn-quiet'}
          onClick={() => setDimension(null)}>所有維度</button>
        {dimensions.map(({ id, label, count }) => <button type="button" key={id}
          className={dimension === id ? 'btn btn-xs btn-primary' : 'btn btn-xs btn-quiet'}
          onClick={() => setDimension(id)}>{label} · {count}</button>)}
      </div>}
      {dimension !== null && <div className="mc-dimension-options">
        <span className="mc-muted">維度：{playerDimensions.find((entry) => entry.id === dimension)?.label}</span>
        <button type="button" className="btn btn-xs btn-quiet" onClick={() => setDimension(null)}>清除篩選</button>
      </div>}
      <div className="card-body mc-item-list mc-management-player-list">
        {list.length === 0 && <p className="mc-muted">沒有符合條件的玩家。</p>}
        {list.map((p) => (
          <article key={p.uuid} className="mc-item-card">
            <div className="mc-item-card-head">
              <div className="flex items-center gap-sm mc-player-name-row mc-management-name-row">
                <PlayerAvatar name={p.name} uuid={p.uuid} platform={p.platform} size="lg" />
                <div className="mc-field-box mc-detail-field mc-management-name-field" data-tone="blue">
                  <span className="mc-field-label"><User size={14} /> Name</span>
                  <div className="mc-detail-copy-row">
                  <button
                    type="button"
                    className="btn btn-quiet dialog-title mc-mono"
                    style={{ justifyContent: 'flex-start', paddingInline: 0 }}
                    onClick={() => onSelectPlayer(p)}
                  >
                    {p.name}
                  </button>
                  <button type="button" className="btn btn-xs btn-quiet btn-square" aria-label="複製名稱" title="複製名稱" onClick={() => copyUuid(p.name)}>
                    {copiedUuid === p.name ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                  </div>
                </div>
              </div>
              <button type="button" className="btn btn-xs btn-quiet btn-square"
                aria-label={expanded.has(p.uuid) ? '收合玩家資訊' : '展開玩家資訊'}
                aria-expanded={expanded.has(p.uuid)} onClick={() => togglePlayer(p.uuid)}>
                {expanded.has(p.uuid) ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
            </div>

            {expanded.has(p.uuid) && <>
            <div className="mc-field-grid">
                <div className="mc-field-box mc-field-box-full mc-detail-field" data-tone="blue">
                  <span className="mc-field-label"><Fingerprint size={14} /> UUID</span>
                  <button type="button" className="btn btn-xs btn-quiet mc-mono"
                    style={{ justifyContent: 'flex-start', paddingInline: 0, minHeight: '1.25rem' }}
                    aria-label="複製 UUID" onClick={() => copyUuid(p.uuid)}>
                    {copiedUuid === p.uuid ? <Check size={12} /> : <Copy size={12} />}
                    <span>{p.uuid}</span>
                  </button>
                </div>
                <div className="mc-field-box mc-detail-field" data-tone="green">
                  <span className="mc-field-label"><Monitor size={14} /> Platform</span>
                  <span className="mc-field-value">{p.platform}</span>
                </div>
                <div className="mc-field-box mc-detail-field" data-tone="purple">
                  <span className="mc-field-label">Version</span>
                  <span className="mc-field-value">{p.version}</span>
                </div>
                <div className="mc-field-box mc-detail-field" data-tone="purple">
                  <span className="mc-field-label"><Box size={14} /> 維度</span>
                <span className="mc-field-value mc-mono">{playerDimensions.find((entry) => entry.id === normalizePlayerDimension(p.dimension))?.label ?? '—'}</span>
              </div>
                <div className="mc-field-box mc-detail-field" data-tone="blue">
                  <span className="mc-field-label"><MapPin size={14} /> 座標</span>
                <span className="mc-field-value mc-mono mc-player-coords" title={p.coords}>{p.coords}</span>
              </div>
                <div className="mc-field-box mc-detail-field" data-tone="blue">
                  <span className="mc-field-label"><Wifi size={14} /> 延遲</span>
                <span className="mc-field-value mc-mono">
                  {p.pingMs !== null ? `${p.pingMs} ms` : '未知'}
                </span>
              </div>
                <div className="mc-field-box mc-player-role-tags">
                  <span className="badge mc-presence-badge" data-online={p.online}><i />{p.online ? '在線' : '離線'}</span>
                  {p.isBanned && <span className="badge">已封鎖</span>}
                  {p.isOp && <OpBadge />}
                  {p.roleLevel && <RoleBadge role={p.roleLevel} />}
                </div>
            </div>

            <div className="mc-item-card-actions">
              <button
                type="button"
                className="btn btn-xs"
                  disabled={p.isBanned && !p.isOp}
                title={p.isOp ? '移除管理員權限 (deop)' : '賦予管理員權限 (op)'}
                onClick={() =>
                  onRequestConfirm({
                    title: p.isOp ? `移除 ${p.name} 的 OP 權限？` : `賦予 ${p.name} OP 權限？`,
                    description: `將對玩家 ${p.name}（${p.uuid}）執行 ${p.isOp ? 'deop' : 'op'}。`,
                    serverName,
                    confirmLabel: p.isOp ? '執行 deop' : '執行 op',
                    onConfirm: () => {},
                  })
                }
              >
                {p.isOp ? <ShieldOff size={12} aria-hidden="true" /> : <Shield size={12} aria-hidden="true" />}
                <span>{p.isOp ? 'deop' : 'op'}</span>
              </button>
              <button
                type="button"
                className="btn btn-xs btn-danger"
                title="踢出伺服器 (kick)"
                disabled={!p.online}
                onClick={() =>
                  onRequestConfirm({
                    title: `確定要踢除 ${p.name}？`,
                    description: '玩家將立即中斷連線，可重新登入。',
                    serverName,
                    confirmLabel: '確定踢除',
                    danger: true,
                    onConfirm: () => {},
                  })
                }
              >
                <UserMinus size={12} aria-hidden="true" />
                <span>kick</span>
              </button>
              <button
                type="button"
                className="btn btn-xs btn-danger"
                title={p.isBanned ? '解除封鎖 (pardon)' : '封鎖玩家 (ban)'}
                  onClick={() => onBanToggle(p)}
              >
                <Ban size={12} aria-hidden="true" />
                <span>{p.isBanned ? 'unban' : 'ban'}</span>
              </button>
            </div>
            </>}
          </article>
        ))}
      </div>
    </section>
  )
}

/* ---------- Audit Log ---------- */
export function AuditView({ logs }: { logs: AuditLogItem[] }) {
  const roleLabels = { tian: '天級', di: '地級', xuan: '玄級', huang: '黃級' }
  const handleExportCsv = () => {
    const csv = exportRowsToSafeCsv(
      ['時間', '操作者', '權限', '動作', '目標', '結果', '來源'],
      logs.map((l) => [l.time, l.actor, roleLabels[l.role], l.action, l.target, l.result, l.source]),
    )
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'audit-logs.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="card">
      <header className="card-header">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <div>
            <h2 className="card-title">權限與稽核 Log</h2>
            <p className="card-description">
              單機 127.0.0.1 無代理標頭時預設天級免登入；CSV 匯出已內建公式注入防護與 UTF-8 BOM。
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={handleExportCsv}>
            <Download size={14} aria-hidden="true" />
            <span>匯出 CSV（安全）</span>
          </button>
        </div>
      </header>
      <div className="card-body mc-item-list-single">
        {logs.map((l) => (
          <article key={l.id} className="mc-item-card">
            <div className="mc-item-card-head">
              <div className="flex flex-wrap items-center gap-xs">
                <strong className="text-sm">{l.action}</strong>
                  <RoleBadge role={l.role} />
                  <span className="badge mc-result-badge" data-result={l.result}>{l.result}</span>
              </div>
              <span className="mc-mono text-xs mc-muted">{l.time}</span>
            </div>
            <div className="mc-item-card-meta">
              <span>操作者：{l.actor}</span>
              <span className="mc-mono">目標：{l.target}</span>
              <span className="mc-mono">來源：{l.source}</span>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
