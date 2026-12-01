import { forwardRef } from 'react'
import RcSelect, { type BaseSelectRef, type SelectProps as RcSelectProps } from 'rc-select'
import './Select.css'

export type SelectSize = 'small' | 'middle' | 'large'
export type SelectStatus = 'error' | 'warning'
export type SelectRef = BaseSelectRef

export interface SelectProps extends Omit<RcSelectProps, 'prefixCls'> {
  /** 选择器尺寸，默认 middle */
  size?: SelectSize
  /** 校验状态 */
  status?: SelectStatus
}

const sizeClassNames: Record<SelectSize, string> = {
  small: 'app-select-sm',
  middle: 'app-select-md',
  large: 'app-select-lg',
}

/** 基于 rc-select 的 Ant Design 风格选择器，支持 rc-select 属性与 ref。 */
const Select = forwardRef<BaseSelectRef, SelectProps>(function Select(
  {
    size = 'middle',
    status,
    className,
    dropdownClassName,
    mode,
    showSearch = mode === 'multiple' || mode === 'tags',
    optionFilterProp = 'label',
    notFoundContent = '暂无数据',
    allowClear,
    clearIcon = (
      <span className="app-select-clear-icon">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="currentColor" />
          <path d="m8.5 8.5 7 7m0-7-7 7" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </span>
    ),
    removeIcon = <span aria-hidden="true">×</span>,
    loading = false,
    suffixIcon = loading ? (
      <span className="app-select-loading-icon" />
    ) : (
      <svg className="app-select-arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="m7 10 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    menuItemSelectedIcon = (
      <svg className="app-select-option-check" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="m5 12 4 4L19 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    ...props
  },
  ref,
) {
  const mergedAllowClear = typeof allowClear === 'object'
    ? { clearIcon, ...allowClear }
    : allowClear

  return (
    <RcSelect
      {...props}
      ref={ref}
      prefixCls="rc-select"
      className={`app-select ${sizeClassNames[size]}${status ? ` app-select-${status}` : ''}${className ? ` ${className}` : ''}`}
      dropdownClassName={`app-select-dropdown${dropdownClassName ? ` ${dropdownClassName}` : ''}`}
      mode={mode}
      showSearch={showSearch}
      optionFilterProp={optionFilterProp}
      notFoundContent={notFoundContent}
      allowClear={mergedAllowClear}
      clearIcon={clearIcon}
      removeIcon={removeIcon}
      loading={loading}
      suffixIcon={suffixIcon}
      menuItemSelectedIcon={menuItemSelectedIcon}
      aria-invalid={props['aria-invalid'] ?? (status === 'error' || undefined)}
    />
  )
})

export default Select
