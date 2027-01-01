import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown } from 'lucide-react'

export interface DropdownOption {
  value: string
  label: string
}

export function StyledDropdown({
  value,
  options,
  onChange,
  disabled = false,
  className = '',
}: {
  value: string
  options: DropdownOption[]
  onChange: (value: string) => void
  disabled?: boolean
  className?: string
}) {
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value))
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(selectedIndex)

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    optionRefs.current[activeIndex]?.focus()
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [open, activeIndex])

  const choose = (index: number) => {
    const option = options[index]
    if (!option) return
    onChange(option.value)
    setOpen(false)
    triggerRef.current?.focus()
  }

  const openAt = (index: number) => {
    if (disabled || options.length === 0) return
    setActiveIndex(index)
    setOpen(true)
  }

  const move = (event: KeyboardEvent<HTMLButtonElement>, direction: -1 | 1) => {
    event.preventDefault()
    const next = (activeIndex + direction + options.length) % options.length
    setActiveIndex(next)
    optionRefs.current[next]?.focus()
  }

  const selected = options.find((option) => option.value === value)
  return <div className="mc-dropdown" ref={rootRef}>
    <button
      ref={triggerRef}
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={menuId}
      disabled={disabled}
      className={`mc-dropdown-trigger ${className}`}
      onClick={() => open ? setOpen(false) : openAt(selectedIndex)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown') { event.preventDefault(); openAt(selectedIndex) }
        if (event.key === 'ArrowUp') { event.preventDefault(); openAt(selectedIndex) }
      }}
    >
      <span className="mc-dropdown-value">{selected?.label ?? '選擇項目'}</span>
      <ChevronDown className="mc-dropdown-chevron" size={16} aria-hidden="true" />
    </button>
    {open && <div id={menuId} className="mc-dropdown-menu" role="listbox" aria-activedescendant={`${menuId}-option-${activeIndex}`}>
      {options.map((option, index) => <button
        key={option.value}
        id={`${menuId}-option-${index}`}
        ref={(element) => { optionRefs.current[index] = element }}
        type="button"
        role="option"
        aria-selected={option.value === value}
        tabIndex={index === activeIndex ? 0 : -1}
        className="mc-dropdown-option"
        onClick={() => choose(index)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') move(event, 1)
          else if (event.key === 'ArrowUp') move(event, -1)
          else if (event.key === 'Home') { event.preventDefault(); setActiveIndex(0); optionRefs.current[0]?.focus() }
          else if (event.key === 'End') { event.preventDefault(); const last = options.length - 1; setActiveIndex(last); optionRefs.current[last]?.focus() }
          else if (event.key === 'Escape') { event.preventDefault(); setOpen(false); triggerRef.current?.focus() }
        }}
      >
        <span>{option.label}</span>
        {option.value === value && <Check size={15} aria-hidden="true" />}
      </button>)}
    </div>}
  </div>
}
