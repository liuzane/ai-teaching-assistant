import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Icon from '@/components/Icon'

export interface DialogProps {
  /** 是否显示弹窗 */
  open: boolean
  /** 标题，不传则不渲染标题栏 */
  title?: ReactNode
  /** 弹窗内容 */
  children?: ReactNode
  /** 自定义底部区域，传 null 隐藏底部 */
  footer?: ReactNode
  /** 确认按钮文案 */
  okText?: string
  /** 取消按钮文案 */
  cancelText?: string
  /** 确认回调，不传则不渲染确认按钮 */
  onOk?: () => void
  /** 取消回调（关闭按钮、遮罩点击、Esc 也会触发） */
  onCancel?: () => void
  /** 确认操作是否正在执行 */
  confirmLoading?: boolean
  /** 确认按钮是否使用危险操作样式 */
  danger?: boolean
  /** 弹窗宽度，默认 520px */
  width?: number | string
  /** 是否显示右上角关闭按钮 */
  closable?: boolean
  /** 点击遮罩是否关闭 */
  maskClosable?: boolean
  /** 是否支持 Esc 关闭 */
  keyboard?: boolean
  /** 弹窗面板的额外 className */
  className?: string
  /** 内容区域的额外 className */
  bodyClassName?: string
}

/**
 * 声明式弹窗组件，用法对齐 Ant Design Modal：在 JSX 中通过 open 控制显隐，
 * 内容写在标签内部。
 * @param {DialogProps} props 组件属性
 * @returns {JSX.Element | null} 弹窗渲染结果
 */
export default function Dialog({
  open,
  title,
  children,
  footer,
  okText = '确定',
  cancelText = '取消',
  onOk,
  onCancel,
  confirmLoading = false,
  danger = false,
  width,
  closable = true,
  maskClosable = true,
  keyboard = true,
  className,
  bodyClassName,
}: DialogProps) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    const previousActiveElement = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.focus()

    return () => {
      document.body.style.overflow = previousOverflow
      previousActiveElement?.focus()
    }
  }, [open])

  useEffect(() => {
    if (!open || !keyboard) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !confirmLoading) {
        event.preventDefault()
        onCancel?.()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, keyboard, confirmLoading, onCancel])

  if (!open) return null

  const showClose = closable && !!onCancel
  const showHeader = title !== undefined || showClose
  const panelStyle: CSSProperties =
    width === undefined
      ? {}
      : { width: typeof width === 'number' ? `${width}px` : width }

  const defaultFooter = (
    <div className="flex justify-end gap-2">
      {onCancel && (
        <button
          type="button"
          disabled={confirmLoading}
          onClick={onCancel}
          className="cursor-pointer rounded-md border border-gray-300 bg-white px-4 py-1.5 text-sm text-gray-700 shadow-sm transition-colors hover:border-blue-400 hover:text-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {cancelText}
        </button>
      )}
      {onOk && (
        <button
          type="button"
          disabled={confirmLoading}
          onClick={onOk}
          className={`flex cursor-pointer items-center justify-center gap-2 rounded-md px-4 py-1.5 text-sm text-white shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
            danger ? 'bg-red-500 hover:bg-red-400' : 'bg-blue-500 hover:bg-blue-400'
          }`}
        >
          {confirmLoading && (
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
          )}
          {okText}
        </button>
      )}
    </div>
  )

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/45"
        aria-hidden="true"
        onClick={() => {
          if (maskClosable && !confirmLoading) onCancel?.()
        }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title !== undefined ? titleId : undefined}
        tabIndex={-1}
        style={panelStyle}
        className={`relative flex max-h-[calc(100vh-64px)] w-full flex-col rounded-xl bg-white shadow-2xl outline-none ${
          width === undefined ? 'max-w-[520px]' : 'max-w-[calc(100vw-32px)]'
        }${className ? ` ${className}` : ''}`}
      >
        {showHeader && (
          <div className="flex items-start gap-3 px-6 pb-3 pt-5">
            <div id={titleId} className="min-w-0 flex-1 text-base font-medium leading-6 text-gray-900">
              {title}
            </div>
            {showClose && (
              <button
                type="button"
                aria-label="关闭"
                onClick={onCancel}
                className="mt-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
              >
                <Icon type="close" size={14} />
              </button>
            )}
          </div>
        )}
        <div className={`min-h-0 flex-1 overflow-auto px-6 ${showHeader ? 'py-1' : 'pt-6'}${bodyClassName ? ` ${bodyClassName}` : ''}`}>
          {children}
        </div>
        {footer !== null && (
          <div className="mt-4 border-t border-gray-100 px-6 py-3">
            {footer === undefined ? defaultFooter : footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
