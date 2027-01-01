import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ChevronDown,
  ChevronUp,
  Cpu,
  Flame,
  GripVertical,
  MoreHorizontal,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react'
import type { ConsoleLine, PlayerInfo, ServerState, Telemetry } from '../types/dashboard'
import { PlayerAvatar } from './PlayerAvatar'
import { PlayerBadges } from './PlayerBadges'
import { formatNumber } from '../formatNumber'

interface PerformancePanelProps {
  telemetry: Telemetry
  serverState: ServerState
  dragProps: DragProps
}

export interface DragProps {
  draggable: boolean
  onDragStart: () => void
  onDragOver: (e: React.DragEvent) => void
  onDrop: () => void
  dragging: boolean
}

function MemoryTrendChart({
  hostValues,
  javaValues,
  labels,
  maxGb,
}: {
  hostValues: number[]
  javaValues: number[]
  labels: string[]
  maxGb: number
}) {
  const width = 420
  const height = 160
  const padLeft = 42
  const padRight = 14
  const padTop = 12
  const padBottom = 26
  const chartW = width - padLeft - padRight
  const chartH = height - padTop - padBottom
  const safeMax = Math.max(maxGb, 1)

  const yTicks = [0, safeMax * 0.25, safeMax * 0.5, safeMax * 0.75, safeMax]
  const count = Math.max(hostValues.length, javaValues.length, 2)

  const toPoints = (values: number[]) =>
    values
      .map((v, i) => {
        const x = padLeft + (count > 1 ? (i / (count - 1)) * chartW : chartW)
        const y = padTop + chartH - Math.min(1, Math.max(0, v / safeMax)) * chartH
        return `${x.toFixed(1)},${y.toFixed(1)}`
      })
      .join(' ')

  const xLabelIndices =
    labels.length <= 5
      ? labels.map((_, i) => i)
      : [0, Math.floor((labels.length - 1) * 0.33), Math.floor((labels.length - 1) * 0.66), labels.length - 1]

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="mc-memory-chart"
      style={{ width: '100%', display: 'block' }}
      role="img"
      aria-label="電腦總記憶體與伺服器 Java 記憶體趨勢圖"
    >
      {/* Y-axis gridlines & labels */}
      {yTicks.map((val, idx) => {
        const y = padTop + chartH - (val / safeMax) * chartH
        return (
          <g key={idx}>
            <line
              x1={padLeft}
              y1={y}
              x2={padLeft + chartW}
              y2={y}
              stroke="currentColor"
              strokeOpacity="0.12"
              strokeWidth="1"
            />
            <text
              x={padLeft - 6}
              y={y + 3.5}
              textAnchor="end"
              fontSize="10"
              fill="currentColor"
              opacity="0.68"
            >
              {formatNumber(val)} GB
            </text>
          </g>
        )
      })}

      {/* Axes */}
      <line
        x1={padLeft}
        y1={padTop}
        x2={padLeft}
        y2={padTop + chartH}
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="1"
      />
      <line
        x1={padLeft}
        y1={padTop + chartH}
        x2={padLeft + chartW}
        y2={padTop + chartH}
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="1"
      />

      {/* X-axis labels */}
      {xLabelIndices.map((i) => {
        const x = padLeft + (count > 1 ? (i / (count - 1)) * chartW : chartW)
        return (
          <text
            key={i}
            x={x}
            y={height - 7}
            textAnchor={i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle'}
            fontSize="10"
            fill="currentColor"
            opacity="0.68"
          >
            {labels[i] ?? ''}
          </text>
        )
      })}

      {/* Host RAM line */}
      <polyline
        fill="none"
        stroke="oklch(68% 0.14 235)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={toPoints(hostValues)}
      />

      {/* Java RAM line */}
      <polyline
        fill="none"
        stroke="oklch(68% 0.16 148)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={toPoints(javaValues)}
      />
    </svg>
  )
}

export function PerformancePanel({
  telemetry,
  serverState,
  dragProps,
}: PerformancePanelProps) {
  const [showAllCores, setShowAllCores] = useState(false)
  const sortedCores = [...telemetry.cores].sort((a, b) => b.percent - a.percent)
  const visibleCores =
    sortedCores.length <= 6 || showAllCores ? sortedCores : sortedCores.slice(0, 6)
  const isRunning = serverState === 'running' || serverState === 'counting_down'
  const loadLevel = (percent: number) => percent >= 80 ? 'high' : percent >= 40 ? 'medium' : 'low'
  const ratioLevel = (used: number, total: number) => total > 0 ? loadLevel(used / total * 100) : 'unknown'

  return (
    <div
      className="mc-panel-wrap"
      data-dragging={dragProps.dragging ? 'true' : 'false'}
      onDragOver={dragProps.onDragOver}
      onDrop={dragProps.onDrop}
    >
      <section className="mc-panel-card mc-performance-card">
        <header
          className="mc-panel-head"
          draggable={dragProps.draggable}
          onDragStart={dragProps.onDragStart}
          title="拖曳標題列可調整區塊順序"
        >
          <div className="mc-panel-title-row">
            <GripVertical size={15} className="mc-drag-hint" aria-hidden="true" />
            <h2 className="mc-panel-title">效能監控</h2>
          </div>
          <span className="badge">
            {isRunning ? '每 3 秒更新' : '每 60 秒節流'}
          </span>
        </header>

        <div className="mc-metric-strip">
          <div className="mc-metric-box" data-load={telemetry.available ? loadLevel(telemetry.hostCpuPercent) : 'unknown'}>
            <span className="mc-metric-label">電腦 CPU</span>
            <span className="mc-metric-value">{telemetry.available ? `${formatNumber(telemetry.hostCpuPercent)}%` : '—'}</span>
          </div>
          <div className="mc-metric-box" data-load={isRunning && telemetry.available ? loadLevel(telemetry.javaCpuPercent) : 'unknown'}>
            <span className="mc-metric-label">伺服器 CPU</span>
            <span className="mc-metric-value">{isRunning && telemetry.available ? `${formatNumber(telemetry.javaCpuPercent)}%` : '—'}</span>
          </div>
          <div className="mc-metric-box" data-load={telemetry.available ? ratioLevel(telemetry.hostRamUsedGb, telemetry.hostRamTotalGb) : 'unknown'}>
            <span className="mc-metric-label">電腦 RAM</span>
            <span className="mc-metric-value" title={`總容量 ${telemetry.hostRamTotalGb} GB`}>
              {telemetry.available ? `${formatNumber(telemetry.hostRamUsedGb)} GB` : '—'}
            </span>
          </div>
          <div className="mc-metric-box" data-load={isRunning && telemetry.available ? ratioLevel(telemetry.javaRamUsedGb, telemetry.javaRamAllocGb) : 'unknown'}>
            <span className="mc-metric-label">伺服器 RAM</span>
            <span className="mc-metric-value">
              {isRunning && telemetry.available ? `${formatNumber(telemetry.javaRamUsedGb)} GB` : '—'}
            </span>
          </div>
          <div className="mc-metric-box" data-load="neutral">
            <span className="mc-metric-label">TICK</span>
            <span className="mc-metric-value">
              {isRunning && telemetry.serverTickCount != null ? telemetry.serverTickCount.toLocaleString() : '—'}
            </span>
          </div>
          <div className="mc-metric-box" data-load={!isRunning || telemetry.tps == null ? 'unknown' : telemetry.tps < 15 ? 'high' : telemetry.tps < 19 ? 'medium' : 'low'}>
            <span className="mc-metric-label">TPS</span>
            <span className="mc-metric-value">
              {isRunning && telemetry.tps != null ? formatNumber(telemetry.tps) : '—'}
            </span>
          </div>
          <div className="mc-metric-box" data-load={!isRunning || telemetry.mspt == null ? 'unknown' : telemetry.mspt >= 50 ? 'high' : telemetry.mspt >= 35 ? 'medium' : 'low'}>
            <span className="mc-metric-label">MSPT</span>
            <span className="mc-metric-value">
              {isRunning && telemetry.mspt != null ? `${formatNumber(telemetry.mspt)} ms` : '—'}
            </span>
          </div>
          <div className="mc-metric-box" data-load={!isRunning || telemetry.serverPingMs == null ? 'unknown' : telemetry.serverPingMs >= 200 ? 'high' : telemetry.serverPingMs >= 100 ? 'medium' : 'low'}>
            <span className="mc-metric-label">PING</span>
            <span className="mc-metric-value">
              {isRunning && telemetry.serverPingMs != null ? `${telemetry.serverPingMs} ms` : '—'}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-xs mc-core-section">
          <div className="flex items-center justify-between gap-sm">
            <span className="text-sm mc-muted">
              CPU 負載
            </span>
            {sortedCores.length > 6 && (
              <button
                type="button"
                className="btn btn-xs btn-quiet"
                onClick={() => setShowAllCores((prev) => !prev)}
              >
                {showAllCores ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                <span>{showAllCores ? '收合' : `展開全部 (${sortedCores.length})`}</span>
              </button>
            )}
          </div>
          <div className="mc-core-grid">
            {visibleCores.map((core) => {
              const load = core.percent >= 80 ? 'high' : core.percent >= 40 ? 'medium' : 'low'
              const hot = core.isHot || load === 'high'
              return (
                <div
                  key={core.index}
                  className="mc-core-tile"
                  data-hot={hot ? 'true' : 'false'}
                  data-load={load}
                >
                  <div className="mc-core-heading">
                    <span className="mc-core-id" aria-label={`核心${core.index}`} title={`核心${core.index}`}><Cpu size={14} aria-hidden="true" />{core.index}</span>
                    {hot && (
                      <span
                        className="mc-core-badge"
                        data-tooltip="主要核心"
                        aria-label="主要核心"
                        tabIndex={0}
                      >
                        <Flame size={13} aria-hidden="true" />
                      </span>
                    )}
                  </div>
                  <strong className="mc-mono text-sm">{formatNumber(core.percent)}%</strong>
                  <div className="mc-core-bar">
                    <span style={{ width: `${Math.min(100, core.percent)}%` }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="mc-spark-wrap flex flex-col gap-xs">
          <div className="flex flex-wrap items-center justify-between gap-sm">
            <span className="text-sm font-semibold">記憶體趨勢圖</span>
            <div className="mc-chart-legend">
              <span className="mc-legend-item">
                <span className="mc-legend-swatch mc-legend-host" />
                電腦總記憶體 ({telemetry.available ? `${formatNumber(telemetry.hostRamUsedGb)} GB` : '—'})
              </span>
              <span className="mc-legend-item">
                <span className="mc-legend-swatch mc-legend-java" />
                伺服器 Java ({isRunning && telemetry.available ? `${formatNumber(telemetry.javaRamUsedGb)} GB` : '—'})
              </span>
            </div>
          </div>
          <MemoryTrendChart
            hostValues={telemetry.hostRamHistoryGb}
            javaValues={
              isRunning
                ? telemetry.javaRamHistoryGb
                : telemetry.javaRamHistoryGb.map(() => 0)
            }
            labels={telemetry.ramHistoryLabels}
            maxGb={telemetry.hostRamTotalGb}
          />
        </div>
      </section>
    </div>
  )
}

interface PlayerStatusPanelProps {
  players: PlayerInfo[]
  refreshing: boolean
  onRefresh: () => void
  onSelectPlayer: (player: PlayerInfo) => void
  onOpenContextMenu: (player: PlayerInfo, x: number, y: number) => void
  dragProps: DragProps
}

export function PlayerStatusPanel({
  players,
  refreshing,
  onRefresh,
  onSelectPlayer,
  onOpenContextMenu,
  dragProps,
}: PlayerStatusPanelProps) {
  const [subTab, setSubTab] = useState<'online' | 'banned'>('online')
  const onlinePlayers = players.filter((p) => p.online && !p.isBanned)
  const bannedPlayers = players.filter((p) => p.isBanned)
  const previousBannedCount = useRef(bannedPlayers.length)
  useEffect(() => {
    if (bannedPlayers.length > previousBannedCount.current) setSubTab('banned')
    else if (bannedPlayers.length < previousBannedCount.current) setSubTab('online')
    previousBannedCount.current = bannedPlayers.length
  }, [bannedPlayers.length])
  const list = subTab === 'online' ? onlinePlayers : bannedPlayers

  return (
    <div
      className="mc-panel-wrap"
      data-dragging={dragProps.dragging ? 'true' : 'false'}
      onDragOver={dragProps.onDragOver}
      onDrop={dragProps.onDrop}
    >
      <section className="mc-panel-card">
        <header
          className="mc-panel-head"
          draggable={dragProps.draggable}
          onDragStart={dragProps.onDragStart}
          title="拖曳標題列可調整區塊順序"
        >
          <div className="mc-panel-title-row">
            <GripVertical size={15} className="mc-drag-hint" aria-hidden="true" />
            <h2 className="mc-panel-title">玩家狀態</h2>
          </div>
          <div className="mc-badge-row">
            <button type="button" className="btn btn-xs btn-quiet" onClick={onRefresh} disabled={refreshing}
              aria-label="刷新玩家在線狀態" title="刷新玩家在線狀態">
              <RefreshCw size={14} className={refreshing ? 'mc-spin' : undefined} /> 刷新
            </button>
            <button
              type="button"
              className={subTab === 'online' ? 'btn btn-xs btn-primary' : 'btn btn-xs btn-quiet'}
              onClick={() => setSubTab('online')}
            >
              在線 {onlinePlayers.length}
            </button>
            <button
              type="button"
              className={subTab === 'banned' ? 'btn btn-xs btn-primary' : 'btn btn-xs btn-quiet'}
              onClick={() => setSubTab('banned')}
            >
              已封鎖 {bannedPlayers.length}
            </button>
          </div>
        </header>

        <div className="mc-player-list">
          {list.length === 0 && (
            <p className="text-sm mc-muted m-0">
              {subTab === 'online' ? '目前無在線玩家' : '目前無封鎖玩家'}
            </p>
          )}
          {list.map((player) => (
            <article
              key={player.uuid}
              className="mc-item-card"
              style={{
                cursor: 'pointer',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.5rem',
                padding: '0.55rem 0.75rem',
              }}
              onClick={() => onSelectPlayer(player)}
              onContextMenu={(e) => {
                e.preventDefault()
                onOpenContextMenu(player, e.clientX, e.clientY)
              }}
            >
              <div className="flex items-center gap-sm" style={{ minWidth: 0 }}>
                <PlayerAvatar name={player.name} uuid={player.uuid} platform={player.platform} />
                <div className="mc-badge-row">
                  <span className="mc-player-name">{player.name}</span>
                    <PlayerBadges platform={player.platform} isOp={player.isOp} />
                </div>
              </div>
              <button
                type="button"
                className="btn btn-xs btn-square btn-quiet"
                aria-label={`${player.name} 更多操作`}
                onClick={(e) => {
                  e.stopPropagation()
                  const rect = e.currentTarget.getBoundingClientRect()
                  onOpenContextMenu(player, rect.left, rect.bottom + 4)
                }}
              >
                <MoreHorizontal size={15} aria-hidden="true" />
              </button>
            </article>
          ))}
        </div>
      </section>
    </div>
  )
}

interface ConsolePanelProps {
  logs: ConsoleLine[]
  onClearLogs: () => void
  onSendCommand: (cmd: string) => Promise<string | null>
  dragProps: DragProps
}

export function ConsolePanel({
  logs,
  onClearLogs,
  onSendCommand,
  dragProps,
}: ConsolePanelProps) {
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)
  const [error, setError] = useState<string | null>(null)
  const [autoScroll, setAutoScroll] = useState(true)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (autoScroll && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [logs, autoScroll])

  const handleScroll = () => {
    const el = logRef.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 28
    setAutoScroll(atBottom)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const cmd = input.trim()
    if (!cmd) return
    const err = await onSendCommand(cmd)
    if (err) {
      setError(err)
      return
    }
    setError(null)
    setHistory((prev) => [cmd, ...prev.slice(0, 29)])
    setHistoryIndex(-1)
    setInput('')
    setAutoScroll(true)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && history.length > 0) {
      e.preventDefault()
      const next = Math.min(historyIndex + 1, history.length - 1)
      setHistoryIndex(next)
      setInput(history[next] ?? '')
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      const next = historyIndex - 1
      setHistoryIndex(next)
      setInput(next >= 0 ? history[next] ?? '' : '')
    }
  }

  return (
    <div
      className="mc-panel-wrap"
      data-dragging={dragProps.dragging ? 'true' : 'false'}
      onDragOver={dragProps.onDragOver}
      onDrop={dragProps.onDrop}
    >
      <section className="mc-panel-card">
        <header
          className="mc-panel-head"
          draggable={dragProps.draggable}
          onDragStart={dragProps.onDragStart}
          title="拖曳標題列可調整區塊順序"
        >
          <div className="mc-panel-title-row">
            <GripVertical size={15} className="mc-drag-hint" aria-hidden="true" />
            <h2 className="mc-panel-title">終端機</h2>
          </div>
          <div className="mc-badge-row">
            {!autoScroll && (
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => {
                  setAutoScroll(true)
                  if (logRef.current) {
                    logRef.current.scrollTop = logRef.current.scrollHeight
                  }
                }}
              >
                <ArrowDown size={13} aria-hidden="true" />
                <span>回到最新</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-xs btn-quiet"
              onClick={onClearLogs}
              title="僅清空前端畫面，不刪除後端日誌檔"
            >
              <Trash2 size={13} aria-hidden="true" />
              <span>清理畫面</span>
            </button>
          </div>
        </header>

        <div ref={logRef} className="mc-console-log" onScroll={handleScroll}>
          {logs.length === 0 ? (
            <span className="mc-log-time">畫面已清空（後端日誌檔仍完整保留）</span>
          ) : (
            logs.map((line) => (
              <div key={line.id} className="mc-log-line">
                <span className="mc-log-time">[{line.time}]</span>
                <span className={`mc-log-lvl-${line.level}`}>
                  {line.level === 'CMD' ? `> ${line.text}` : `[${line.level}] ${line.text}`}
                </span>
              </div>
            ))
          )}
        </div>

        <form className="mc-console-form" onSubmit={handleSubmit}>
          <input
            type="text"
            className="input mc-console-input"
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
              if (error) setError(null)
            }}
            onKeyDown={handleKeyDown}
            placeholder="輸入指令（上下鍵切換歷史）"
            aria-label="伺服器終端機指令"
          />
          <button type="submit" className="btn btn-primary">
            <Send size={14} aria-hidden="true" />
            <span>發送</span>
          </button>
        </form>
        {error && (
          <p className="text-xs m-0" style={{ color: 'var(--status-danger)' }}>
            {error}
          </p>
        )}
      </section>
    </div>
  )
}
