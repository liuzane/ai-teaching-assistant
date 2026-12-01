import { forwardRef, type InputHTMLAttributes } from 'react'

export type InputSize = 'small' | 'middle' | 'large'
export type InputStatus = 'error' | 'warning'

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** 输入框尺寸，默认 middle */
  size?: InputSize
  /** 校验状态 */
  status?: InputStatus
}

const sizeClassNames: Record<InputSize, string> = {
  small: 'h-6 rounded px-[7px] text-sm',
  middle: 'h-8 rounded-md px-[11px] text-sm',
  large: 'h-10 rounded-lg px-[11px] text-base',
}

const statusClassNames: Record<InputStatus, string> = {
  error: 'border-red-500 hover:border-red-400 focus:border-red-500 focus:ring-red-500/10',
  warning: 'border-amber-500 hover:border-amber-400 focus:border-amber-500 focus:ring-amber-500/10',
}

/** Ant Design 风格输入框，支持原生 input 属性与 ref。 */
const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { size = 'middle', status, className, ...props },
  ref,
) {
  const borderClassName = status
    ? statusClassNames[status]
    : 'border-gray-300 hover:border-blue-400 focus:border-blue-500 focus:ring-blue-500/10'

  // readOnly 时仍允许获得焦点（原生 input 的文本选择依赖焦点），但隐藏所有聚焦视觉：
  // 透明光标、无 focus 环、聚焦/悬停时边框不变色，从而呈现“不聚焦但可选择”的展示态。
  const readOnlyClassNames =
    'read-only:caret-transparent read-only:focus:ring-0 read-only:focus:border-gray-300 read-only:hover:border-gray-300'

  return (
    <input
      {...props}
      ref={ref}
      aria-invalid={props['aria-invalid'] ?? (status === 'error' || undefined)}
      className={`block w-full min-w-0 border bg-white text-gray-900 outline-none transition-[border-color,box-shadow] placeholder:text-gray-400 focus:ring-2 ${readOnlyClassNames} disabled:cursor-not-allowed disabled:border-gray-200 disabled:bg-gray-100 disabled:text-gray-400 disabled:hover:border-gray-200 ${sizeClassNames[size]} ${borderClassName}${className ? ` ${className}` : ''}`}
    />
  )
})

export default Input
