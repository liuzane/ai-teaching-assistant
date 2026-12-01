import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export interface DropdownItem {
  key: string
  label: string
  icon?: ReactNode
  danger?: boolean
  onSelect: () => void
  onClick?: (event: React.MouseEvent) => void
}

interface DropdownProps {
  /** 菜单触发器内容 */
  trigger: ReactNode
  /** 触发器的无障碍名称 */
  triggerLabel: string
  items: DropdownItem[]
  disabled?: boolean
  onClick?: (event: React.MouseEvent) => void
}

/** 轻量操作菜单，支持点击外部关闭和 Escape 关闭。 */
export default function Dropdown({ trigger, triggerLabel, items, disabled = false, onClick }: DropdownProps) {
  const [open, setOpen] = useState(false)
  const [placement, setPlacement] = useState<'bottom' | 'top'>('bottom')
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLSpanElement>(null)
  const menuId = useId()

  // 判断触发器下方剩余空间是否足够展示菜单，不足则向上展开
  const updatePlacement = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return

    const gap = 8
    const estimatedMenuHeight = items.length * 44 + 12
    const spaceBelow = window.innerHeight - rect.bottom - gap
    const spaceAbove = rect.top - gap

    setPlacement(spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow ? 'top' : 'bottom')
  }, [items.length])

  useLayoutEffect(() => {
    if (!open) return
    updatePlacement()
  }, [open, updatePlacement])

  useEffect(() => {
    if (!open) return

    window.addEventListener('resize', updatePlacement)
    window.addEventListener('scroll', updatePlacement, true)
    return () => {
      window.removeEventListener('resize', updatePlacement)
      window.removeEventListener('scroll', updatePlacement, true)
    }
  }, [open, updatePlacement])

  useEffect(() => {
    if (!open) return

    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative shrink-0" onClick={onClick}>
      <span
        ref={triggerRef}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-disabled={disabled || undefined}
        onClick={() => {
          if (disabled) return
          setOpen((value) => !value)
        }}
        onKeyDown={(event) => {
          if (disabled) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setOpen((value) => !value)
          }
        }}
        className="inline-block"
      >
        {trigger}
      </span>

      {open && !disabled && (
        <div
          id={menuId}
          role="menu"
          aria-label={triggerLabel}
          className={`absolute right-0 z-50 w-36 rounded-xl border border-gray-100 bg-white p-1.5 shadow-xl shadow-gray-200/70 ${
            placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2'
          }`}
        >
          {items.map((item, index) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                item.onSelect()
              }}
              className={`flex w-full cursor-pointer items-center gap-2 rounded-lg ${index === 0 ? '' : 'mt-1'} px-3 py-2.5 text-left text-sm transition-colors ${
                item.danger
                  ? 'bg-red-50 text-red-500 hover:bg-red-100'
                  : 'text-gray-700 hover:bg-gray-100'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
