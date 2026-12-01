export interface SpinnerProps {
  /** 直径，单位 px，默认使用全局样式中的 36px */
  size?: number
  /** 边框宽度，单位 px，默认使用全局样式中的 3px */
  borderWidth?: number
}

/** 通用旋转加载指示器，可通过 size 和 borderWidth 调整尺寸。 */
export default function Spinner({ size, borderWidth }: SpinnerProps) {
  return (
    <div
      className="spinner"
      style={{ width: size, height: size, borderWidth }}
    />
  )
}
