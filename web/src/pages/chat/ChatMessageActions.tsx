import { useEffect, useState } from 'react'
import Icon from '@/components/Icon'
import { textToAudio } from '@/api/chat'

/** 去掉 Markdown 标记、图片链接与表情符号，只保留中文、数字和标点，用于语音合成 */
function toSpeechText(markdown: string) {
  return markdown
    .replace(/^:::.*$[\s\S]*?^:::.*$/gm, '') // 自定义指令块（如 :::related-lesson-images ... :::）整体丢弃
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // 图片
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // 链接只保留文字
    .replace(/<[^>]+>/g, '') // HTML 标签
    .replace(/```[\s\S]*?```|`[^`]*`/g, '') // 代码
    .replace(/[^0-9\u4e00-\u9fa5\u3000-\u303f\uff01-\uff20\uff3b-\uff40\uff5b-\uff65\u00b7\u2014\u2018-\u201d\u2026\s]/g, ' ')
    .split('\n')
    .map((line) =>
      line
        .replace(/\s+/g, ' ')
        .replace(/\s*([，。！？；：、,.!?;:])\s*/g, '$1')
        .replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '$1')
        .trim(),
    )
    .filter(Boolean)
    .join('\n')
}

/**
 * 消息操作栏：复制 / 播放语音 / 编辑等操作按钮
 */
export default function ChatMessageActions({
  isUser,
  content,
  streaming,
  onEdit,
}: {
  isUser: boolean
  content: string
  streaming: boolean
  onEdit?: (content: string) => void
}) {
  const [copied, setCopied] = useState(false)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [audioLoading, setAudioLoading] = useState(false)
  const [playing, setPlaying] = useState(false)

  // 音频地址就绪且处于播放状态时播放；停止播放或组件卸载时暂停
  useEffect(() => {
    if (!audioUrl || !playing) return
    const audio = new Audio(audioUrl)
    audio.onended = () => setPlaying(false)
    audio.onerror = () => {
      setPlaying(false)
      setAudioUrl(null)
    }
    void audio.play().catch(() => setPlaying(false))
    return () => {
      audio.pause()
    }
  }, [audioUrl, playing])

  // 音频地址变化或组件卸载时释放 Object URL
  useEffect(() => {
    if (!audioUrl) return
    return () => URL.revokeObjectURL(audioUrl)
  }, [audioUrl])

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // 降级方案：创建临时 textarea
      const textarea = document.createElement('textarea')
      textarea.value = content
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }
  }

  /** 点击播放：首次点击请求文字转语音接口，之后复用已生成的音频；播放中点击则停止 */
  const handlePlay = async () => {
    if (audioLoading) return
    if (playing) {
      setPlaying(false)
      return
    }
    if (audioUrl) {
      setPlaying(true)
      return
    }

    setAudioLoading(true)
    try {
      setAudioUrl(await textToAudio(toSpeechText(content)))
      setPlaying(true)
    } catch (error) {
      console.error('语音播放失败', error)
    } finally {
      setAudioLoading(false)
    }
  }

  const handleEdit = () => {
    if (!streaming && onEdit) {
      onEdit(content)
    }
  }

  return (
    <div
      className={`flex items-center gap-1 text-gray-400 opacity-0 transition-opacity group-hover:opacity-100 ${
        isUser ? 'justify-end' : 'justify-start'
      }`}
    >
      <button
        type="button"
        onClick={handleCopy}
        className="flex items-center gap-1 rounded-md p-1 text-xs cursor-pointer hover:bg-gray-100 hover:text-gray-600 transition-colors"
        aria-label={copied ? '已复制' : '复制'}
        title={copied ? '已复制' : '复制'}
      >
        <Icon type={copied ? 'check' : 'copy'} size={14} />
      </button>

      {!isUser && (
        <button
          type="button"
          onClick={handlePlay}
          disabled={audioLoading}
          className="flex items-center gap-1 rounded-md p-1 text-xs cursor-pointer hover:bg-gray-100 hover:text-gray-600 transition-colors disabled:cursor-not-allowed disabled:opacity-40"
          aria-label={playing ? '停止播放' : '播放语音'}
          title={audioLoading ? '正在合成语音…' : playing ? '停止播放' : '播放语音'}
        >
          <Icon
            type={playing ? 'pause' : 'speaker'}
            size={14}
            className={audioLoading ? 'animate-pulse' : undefined}
          />
        </button>
      )}

      {isUser && (
        <button
          type="button"
          onClick={handleEdit}
          disabled={streaming}
          className="flex items-center gap-1 rounded-md p-1 text-xs cursor-pointer hover:bg-gray-100 hover:text-gray-600 transition-colors disabled:cursor-not-allowed disabled:opacity-40"
          aria-label="编辑"
          title="编辑并重新发送"
        >
          <Icon type="edit" size={14} />
        </button>
      )}
    </div>
  )
}
