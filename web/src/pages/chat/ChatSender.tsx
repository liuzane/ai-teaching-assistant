import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  createStreamingSpeechRecognition,
  type StreamingSpeechRecognitionSession,
} from '@/api/audio'
import Icon from '@/components/Icon'

const PCM_CHUNK_SAMPLES = 960

/** 将 Web Audio 浮点采样实时重采样为 FunASR 所需的 16kHz 16 位 PCM */
function createPcm16Chunk(input: Float32Array, sourceSampleRate: number): Int16Array<ArrayBuffer> {
  const ratio = sourceSampleRate / 16000
  const outputLength = sourceSampleRate === 16000 ? input.length : Math.floor(input.length / ratio)
  const output = new Int16Array(outputLength)

  for (let index = 0; index < outputLength; index += 1) {
    let sample: number
    if (sourceSampleRate === 16000) {
      sample = input[index]
    } else {
      const position = index * ratio
      const left = Math.floor(position)
      const right = Math.min(left + 1, input.length - 1)
      const weight = position - left
      sample = input[left] + (input[right] - input[left]) * weight
    }
    sample = Math.max(-1, Math.min(1, sample))
    output[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
  }
  return output
}

interface ChatSenderProps {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  /** 正在生成回复：发送按钮切换为停止按钮 */
  streaming?: boolean
  /** 点击停止生成 */
  onStop?: () => void
  /** 用户信息未就绪等情况下禁用发送和录音 */
  disabled?: boolean
}

/**
 * 聊天输入区：文本框 + 麦克风 + 发送/停止按钮，支持 Enter 发送、Shift+Enter 换行
 * @param {ChatSenderProps} props 组件属性
 * @param {string} props.value 输入框内容
 * @param {(value: string) => void} props.onChange 输入内容变化回调
 * @param {() => void} props.onSubmit 发送回调
 * @param {boolean} [props.streaming] 正在生成回复时按钮显示为停止并触发 onStop
 * @param {() => void} [props.onStop] 停止生成回调
 * @param {boolean} [props.disabled] 用户信息未就绪等情况下禁用发送和录音
 * @returns {JSX.Element} 输入区渲染结果
 */
export default function ChatSender({
  value,
  onChange,
  onSubmit,
  streaming = false,
  onStop,
  disabled = false,
}: ChatSenderProps) {
  const [recording, setRecording] = useState(false)
  const [starting, setStarting] = useState(false)
  const [recognizing, setRecognizing] = useState(false)
  const [voiceError, setVoiceError] = useState('')
  const recognitionSessionRef = useRef<StreamingSpeechRecognitionSession | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const audioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const audioProcessorRef = useRef<ScriptProcessorNode | null>(null)
  const pendingPcmRef = useRef(new Int16Array(0))
  const baseValueRef = useRef(value)
  const latestValueRef = useRef(value)
  const mountedRef = useRef(true)

  useEffect(() => {
    latestValueRef.current = value
  }, [value])

  const stopAudioCapture = useCallback(() => {
    if (audioProcessorRef.current) {
      audioProcessorRef.current.onaudioprocess = null
      audioProcessorRef.current.disconnect()
      audioProcessorRef.current = null
    }
    audioSourceRef.current?.disconnect()
    audioSourceRef.current = null
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop())
    mediaStreamRef.current = null
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      void audioContextRef.current.close()
    }
    audioContextRef.current = null
    pendingPcmRef.current = new Int16Array(0)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      recognitionSessionRef.current?.cancel()
      recognitionSessionRef.current = null
      stopAudioCapture()
    }
  }, [stopAudioCapture])

  const handleRecognitionError = useCallback((error: unknown) => {
    recognitionSessionRef.current = null
    stopAudioCapture()
    if (!mountedRef.current) return
    setStarting(false)
    setRecording(false)
    setRecognizing(false)
    setVoiceError(error instanceof Error ? error.message : '语音识别失败，请重试')
  }, [stopAudioCapture])

  /** 按 FunASR 推荐的 960 采样点（60ms）分片，剩余不足一片的数据留到下次发送 */
  const sendPcmAudio = (session: StreamingSpeechRecognitionSession, chunk: Int16Array<ArrayBuffer>) => {
    const pending = pendingPcmRef.current
    const merged = new Int16Array(pending.length + chunk.length)
    merged.set(pending)
    merged.set(chunk, pending.length)

    let offset = 0
    while (offset + PCM_CHUNK_SAMPLES <= merged.length) {
      session.sendAudio(merged.subarray(offset, offset + PCM_CHUNK_SAMPLES))
      offset += PCM_CHUNK_SAMPLES
    }
    pendingPcmRef.current = merged.slice(offset)
  }

  /** 停止采集并发送剩余 PCM，继续等待服务端最后的在线结果和句尾纠错 */
  const finishRecording = () => {
    const session = recognitionSessionRef.current
    if (!session) return
    try {
      const pending = pendingPcmRef.current
      if (pending.length) session.sendAudio(pending)
      stopAudioCapture()
      setRecording(false)
      setRecognizing(true)
      session.finish()
    } catch (error) {
      session.cancel()
      handleRecognitionError(error)
    }
  }

  /** 建立 ASR 连接并开始边采集、边发送、边回写识别文本 */
  const handleMicrophoneClick = async () => {
    if (recording) {
      finishRecording()
      return
    }
    if (disabled || starting || recognizing) return
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
      setVoiceError('当前浏览器不支持录音')
      return
    }

    setVoiceError('')
    setStarting(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      })
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      mediaStreamRef.current = stream

      const session = await createStreamingSpeechRecognition({
        onText: (text) => {
          if (!mountedRef.current) return
          const baseValue = baseValueRef.current
          onChange(baseValue ? `${baseValue}\n${text}` : text)
        },
        onDone: (text) => {
          recognitionSessionRef.current = null
          stopAudioCapture()
          if (!mountedRef.current) return
          setRecording(false)
          setRecognizing(false)
          setVoiceError(text.trim() ? '' : '未识别到语音内容')
        },
        onError: handleRecognitionError,
      })
      if (!mountedRef.current) {
        session.cancel()
        stopAudioCapture()
        return
      }

      recognitionSessionRef.current = session
      baseValueRef.current = latestValueRef.current
      const audioContext = new AudioContext({ sampleRate: 16000 })
      audioContextRef.current = audioContext
      const source = audioContext.createMediaStreamSource(stream)
      const processor = audioContext.createScriptProcessor(2048, 1, 1)
      audioSourceRef.current = source
      audioProcessorRef.current = processor

      processor.onaudioprocess = (event) => {
        if (recognitionSessionRef.current !== session) return
        try {
          const chunk = createPcm16Chunk(
            event.inputBuffer.getChannelData(0),
            audioContext.sampleRate,
          )
          sendPcmAudio(session, chunk)
        } catch (error) {
          session.cancel()
          handleRecognitionError(error)
        }
      }
      source.connect(processor)
      processor.connect(audioContext.destination)
      await audioContext.resume()
      if (!mountedRef.current) return
      setRecording(true)
    } catch (error) {
      recognitionSessionRef.current?.cancel()
      if (error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
        handleRecognitionError(new Error('麦克风不可用，请检查浏览器权限'))
      } else if (error instanceof DOMException && error.name === 'NotFoundError') {
        handleRecognitionError(new Error('未检测到可用的麦克风'))
      } else {
        handleRecognitionError(error instanceof Error ? error : new Error('无法启动录音，请检查麦克风后重试'))
      }
    } finally {
      if (mountedRef.current) setStarting(false)
    }
  }

  /**
   * 表单提交处理：阻止默认提交行为后触发发送
   * @param {FormEvent} event 表单提交事件
   * @returns {void} 无返回值
   */
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    onClickSend()
  }

  /**
   * 发送当前输入：内容为空或禁用状态下不触发
   * @param 无
   * @returns {void} 无返回值
   */
  const onClickSend = () => {
    if (disabled || starting || recording || recognizing || !value.trim()) return
    onSubmit()
  }

  /**
   * 键盘事件处理：Enter 发送，Shift+Enter 换行，输入法组字期间不发送
   * @param {KeyboardEvent<HTMLTextAreaElement>} event 文本框键盘事件
   * @returns {void} 无返回值
   */
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      onClickSend()
    }
  }

  const voiceActive = starting || recording || recognizing
  const canSend = !disabled && !voiceActive && !!value.trim()
  const microphoneLabel = recording
    ? '停止录音'
    : starting
      ? '正在请求麦克风权限'
      : recognizing
        ? '正在识别语音'
        : '语音输入'

  return (
    <div className="px-2">
      <form
        onSubmit={handleSubmit}
        className="mx-auto max-w-3xl rounded-2xl border border-gray-300 bg-white p-3 transition-colors focus-within:border-indigo-500"
      >
        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          readOnly={voiceActive}
          rows={2}
          placeholder="询问 AI 教学助手"
          className="max-h-40 w-full resize-none border-none bg-transparent px-2 py-1 text-sm leading-relaxed outline-none"
        />
        <div className="flex items-center justify-end gap-2">
          {(recording || starting || recognizing) && (
            <span className={`mr-auto px-2 text-xs ${recording ? 'text-indigo-500' : 'text-gray-400'}`}>
              {recording ? '正在录音，点击图标停止' : starting ? '正在请求麦克风权限…' : '正在识别语音…'}
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleMicrophoneClick()}
            disabled={!recording && (disabled || starting || recognizing)}
            aria-label={voiceError || microphoneLabel}
            aria-pressed={recording}
            title={voiceError || microphoneLabel}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              recording
                ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                : voiceError
                  ? 'bg-red-50 text-red-500 hover:bg-red-100'
                  : 'text-gray-500 hover:bg-gray-100'
            }`}
          >
            <Icon
              type={recording ? 'recording' : 'microphone'}
              size={18}
              className={starting || recognizing ? 'animate-pulse' : undefined}
            />
          </button>
          {streaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="停止生成"
              title="停止生成"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-white cursor-pointer transition-colors hover:bg-indigo-500"
            >
              <Icon type="pause" size={16} color="white" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!canSend}
              aria-label="发送"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-white cursor-pointer transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-indigo-300"
            >
              <Icon type="send" size={16} color="white" />
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
