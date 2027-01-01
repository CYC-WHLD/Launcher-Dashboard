import { useEffect, useRef, useState } from 'react'
import { StyledDropdown } from './StyledDropdown'

export interface ConfirmRequest {
  title: string
  description: string
  serverName: string
  confirmLabel: string
  danger?: boolean
  requireTypedServerName?: boolean
  allowReason?: boolean
  backupBaseName?: string
  onConfirm: (reason?: string, format?: 'zip' | 'tar.gz') => void
}

interface ConfirmDialogProps {
  request: ConfirmRequest | null
  onClose: () => void
}

export function ConfirmDialog({ request, onClose }: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [typed, setTyped] = useState('')
  const [reason, setReason] = useState('')
  const [format, setFormat] = useState<'zip' | 'tar.gz'>('zip')

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (request) {
      setTyped('')
      setReason('')
      setFormat('zip')
      if (!dialog.open) dialog.showModal()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [request])

  const canConfirm =
    !request?.requireTypedServerName || typed.trim() === request.serverName.trim()

  const handleConfirm = () => {
    if (!request || !canConfirm) return
    request.onConfirm(reason.trim() || undefined, request.backupBaseName ? format : undefined)
    onClose()
  }

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      role="alertdialog"
      aria-labelledby="mc-confirm-title"
      aria-describedby="mc-confirm-desc"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      {request && (
        <>
          <header className="dialog-header">
            <h2 className="dialog-title" id="mc-confirm-title">
              {request.title}
            </h2>
            <p className="dialog-description" id="mc-confirm-desc">
              {request.description}
            </p>
          </header>
          <div className="dialog-body flex flex-col gap-sm">
            <div className="mc-metric-box">
              <span className="mc-metric-label">目標伺服器</span>
              <strong className="mc-mono">{request.serverName}</strong>
            </div>
            {request.requireTypedServerName && (
              <label className="flex flex-col gap-xs">
                <span className="text-sm mc-muted">
                  請輸入伺服器名稱「{request.serverName}」以確認：
                </span>
                <input
                  type="text"
                  className="input"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder={request.serverName}
                  autoComplete="off"
                />
              </label>
            )}
            {request.allowReason && (
              <label className="flex flex-col gap-xs">
                <span className="text-sm mc-muted">理由（選填）</span>
                <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="輸入理由" />
              </label>
            )}
            {request.backupBaseName && (
              <label className="flex flex-col gap-xs">
                <span className="text-sm mc-muted">壓縮格式</span>
                <StyledDropdown className="select" value={format} onChange={(next) => setFormat(next as 'zip' | 'tar.gz')}
                  options={[{ value: 'zip', label: 'ZIP（預設）' }, { value: 'tar.gz', label: 'TAR.GZ' }]} />
                <span className="mc-mono text-xs mc-muted">{request.backupBaseName}.{format}</span>
              </label>
            )}
          </div>
          <footer className="dialog-footer">
            <button type="button" className="btn" onClick={onClose} autoFocus>
              取消
            </button>
            <button
              type="button"
              className={request.danger ? 'btn btn-primary btn-danger' : 'btn btn-primary'}
              disabled={!canConfirm}
              onClick={handleConfirm}
            >
              {request.confirmLabel}
            </button>
          </footer>
        </>
      )}
    </dialog>
  )
}
