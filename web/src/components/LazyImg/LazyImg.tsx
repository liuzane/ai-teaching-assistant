import { useState } from 'react'
import './LazyImg.css'

interface LazyImgProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  /** 是否显示骨架占位（默认 true） */
  showSkeleton?: boolean
}

/**
 * 懒加载图片组件：骨架屏加在 img 自身背景上，加载完成或失败时移除骨架类名
 */
export default function LazyImg({
  src,
  alt,
  showSkeleton = true,
  className = '',
}: LazyImgProps) {
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState(false)

  const skeleton = showSkeleton && !loaded && !error

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onLoad={() => setLoaded(true)}
      onError={() => setError(true)}
      className={'block ' + (skeleton ? 'lazy-img-skeleton ' : '') + className}
    />
  )
}
