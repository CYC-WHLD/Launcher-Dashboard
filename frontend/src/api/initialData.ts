import type {
  AuditLogItem, BackupItem, ConsoleLine, DatapackItem, ModItem, PlayerInfo,
  PropertyEntry, ScheduleItem, ServerInfo, ServerRuntimeConfig, Telemetry,
} from '../types/dashboard'

export const INITIAL_RUNTIME_CONFIG: ServerRuntimeConfig = {
  rootDir: '', javaPath: 'java', serverJar: '', minRamGb: 1, maxRamGb: 4, jvmArgs: '',
}

export const EMPTY_SERVER: ServerInfo = {
  serverId: '', displayName: '尚未選擇伺服器', state: 'unknown', maintenanceMode: false,
  cooldownUntilMs: null, countdownUntilMs: null, version: '—', bridgeConnected: false,
}

export const INITIAL_SERVERS: ServerInfo[] = []
export const INITIAL_PLAYERS: PlayerInfo[] = []
export const INITIAL_CONSOLE_LOGS: ConsoleLine[] = []
export const INITIAL_SCHEDULES: ScheduleItem[] = []
export const INITIAL_PROPERTIES: PropertyEntry[] = []
export const INITIAL_MODS: ModItem[] = []
export const INITIAL_DATAPACKS: DatapackItem[] = []
export const INITIAL_BACKUPS: BackupItem[] = []
export const INITIAL_AUDIT_LOGS: AuditLogItem[] = []

export const INITIAL_TELEMETRY: Telemetry = {
  available: false,
  hostCpuPercent: 0, hostRamUsedGb: 0, hostRamTotalGb: 0,
  javaCpuPercent: 0, javaRamUsedGb: 0, javaRamAllocGb: 0,
  tps: null, mspt: null, serverTickCount: null, serverPingMs: null,
  cores: [], hostRamHistoryGb: [], javaRamHistoryGb: [], ramHistoryLabels: [],
}
