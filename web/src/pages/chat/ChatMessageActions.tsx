import { useEffect, useRef, useState } from 'react'
import Icon from '@/components/Icon'
import { textToSpeech } from '@/api/audio'

/** 去掉 Markdown 标记、图片链接与表情符号，只保留中文、数字和标点，用于语音合成 */
function toSpeechText(markdown: string) {
  return markdown
    .replace(/^:::.*$[\s\S]*?^:::.*$/gm, '') // 自定义指令块（如 :::related-lesson-images ... :::）整体丢弃
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // 图片
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // 链接只保留文字
    .replace(/<[^>]+>/g, '') // HTML 标签
    .replace(/```[\s\S]*?```|`[^`]*`/g, '') // 代码
    .replace(/[（(]\s*(?:[A-Za-z\u00c0-\u024f]+\s*)+[)）]/g, '') // 拼音注音连同括号一起去掉；括号内有中文则保留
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
    .join('。')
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
  const [audioLoading, setAudioLoading] = useState(false)
  const [playing, setPlaying] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const abortRef = useRef<(() => void) | null>(null)
  const objectUrlRef = useRef<string | null>(null)

  // 卸载时中止音频流、暂停播放并释放 Object URL
  useEffect(
    () => () => {
      abortRef.current?.()
      audioRef.current?.pause()
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    },
    [],
  )

  /** 停止当前音频并中断流式请求，确保下次播放重新合成 */
  const resetAudio = () => {
    abortRef.current?.()
    abortRef.current = null
    const audio = audioRef.current
    if (audio) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      audioRef.current = null
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current)
      objectUrlRef.current = null
    }
    setAudioLoading(false)
    setPlaying(false)
  }

  /** 流式合成并边收边播：支持 MediaSource 时增量追加音频片段，否则等整段音频收齐后播放 */
  const startStream = () => {
    setAudioLoading(true)

    let contentType = 'audio/mpeg'
    let mediaSource: MediaSource | null = null
    let sourceBuffer: SourceBuffer | null = null
    let ended = false
    const queue: Uint8Array<ArrayBuffer>[] = []
    const chunks: Uint8Array<ArrayBuffer>[] = []

    const play = () => {
      const audio = audioRef.current
      if (!audio) return
      void audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false))
    }

    const endOfStream = () => {
      if (mediaSource?.readyState === 'open') mediaSource.endOfStream()
    }

    // SourceBuffer 同一时间只允许一次 append，前一段完成后继续追加队列
    const appendNext = () => {
      if (!sourceBuffer || sourceBuffer.updating || queue.length === 0) return
      sourceBuffer.appendBuffer(queue.shift() as Uint8Array<ArrayBuffer>)
    }

    const finishIfDrained = () => {
      if (ended && !sourceBuffer?.updating && queue.length === 0) endOfStream()
    }

    abortRef.current = textToSpeech(toSpeechText(content), {
      onStart: (mime) => {
        contentType = mime
        // 浏览器不支持该容器格式时退回整段 Blob 播放
        if (!MediaSource.isTypeSupported(mime)) return

        mediaSource = new MediaSource()
        objectUrlRef.current = URL.createObjectURL(mediaSource)
        const audio = new Audio(objectUrlRef.current)
        audio.onended = () => setPlaying(false)
        audioRef.current = audio

        mediaSource.addEventListener(
          'sourceopen',
          () => {
            if (!mediaSource) return
            sourceBuffer = mediaSource.addSourceBuffer(mime)
            sourceBuffer.addEventListener('updateend', () => {
              appendNext()
              setAudioLoading(false)
              finishIfDrained()
            })
            appendNext()
            play()
          },
          { once: true },
        )
      },
      onChunk: (chunk) => {
        if (!mediaSource) {
          chunks.push(chunk)
          return
        }
        queue.push(chunk)
        appendNext()
      },
      onDone: () => {
        ended = true
        setAudioLoading(false)
        if (mediaSource) {
          finishIfDrained()
          return
        }
        // 回退：整段音频收齐后一次性播放
        objectUrlRef.current = URL.createObjectURL(new Blob(chunks, { type: contentType }))
        const audio = new Audio(objectUrlRef.current)
        audio.onended = () => setPlaying(false)
        audioRef.current = audio
        play()
      },
      onError: (error) => {
        console.error('语音播放失败', error)
        resetAudio()
      },
    })
  }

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

  /** 播放或停止语音；停止后再次播放会重新发起请求，不从上次位置续播 */
  const handlePlay = () => {
    if (audioLoading || playing) {
      resetAudio()
      return
    }

    // 自然播放结束后也丢弃旧音频，保证每次播放都重新合成
    if (audioRef.current) resetAudio()
    startStream()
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
          className="flex items-center gap-1 rounded-md p-1 text-xs cursor-pointer hover:bg-gray-100 hover:text-gray-600 transition-colors"
          aria-label={audioLoading || playing ? '停止播放' : '播放语音'}
          title={audioLoading ? '停止语音合成' : playing ? '停止播放' : '播放语音'}
        >
          <Icon
            type={audioLoading || playing ? 'pause' : 'speaker'}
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
