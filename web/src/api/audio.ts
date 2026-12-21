import { ACCESS_TOKEN_KEY } from '@/consts/request'
import { getStorage } from '@/utils/local-storage'
import { request } from '@/utils/request'

/** 文字转语音的流式回调 */
export interface TextToSpeechCallbacks {
  /** 收到响应头：contentType 为服务端返回的音频 MIME 类型（如 audio/mpeg） */
  onStart?: (contentType: string) => void
  /** 收到一段音频二进制，可立即交给播放器解码 */
  onChunk?: (chunk: Uint8Array<ArrayBuffer>) => void
  /** 音频全部接收完毕 */
  onDone?: () => void
  /** 请求或读取失败（调用方主动中止时不触发） */
  onError?: (error: Error) => void
}

/**
 * 文字转语音（对应后端 POST /audio/tts），流式读取音频二进制。
 * 后端边合成边返回（chunked），这里通过 responseType: 'stream' 逐段读取，
 * 调用方可借助 MediaSource 边收边播，无需等整段音频生成完毕。
 * 语音合成耗时可能较长，因此关闭默认超时。
 * @param text 要合成的文本
 * @param callbacks 流式回调
 * @param voice 音色，不传则使用服务端默认音色
 * @returns 中止函数，调用后断开音频流
 */
export function textToSpeech(
  text: string,
  callbacks: TextToSpeechCallbacks,
  voice?: string,
): () => void {
  const controller = new AbortController()
  let cancelStream: (() => void) | null = null

  void (async () => {
    try {
      const response = await request<globalThis.Response>({
        url: '/audio/tts',
        method: 'POST',
        data: { text, ...(voice ? { voice } : {}) },
        responseType: 'stream',
        timeout: 0,
        signal: controller.signal,
      })

      if (!response.ok || !response.body) {
        throw new Error(`语音合成失败（HTTP ${response.status}）`)
      }

      callbacks.onStart?.(response.headers.get('Content-Type') ?? 'audio/mpeg')

      const reader = response.body.getReader()
      // 请求工具只会在收到响应头前转发 AbortSignal，因此读取阶段必须主动取消 body，
      // 断开 HTTP 音频流，让后端通过客户端断开异常及时取消上游合成。
      cancelStream = () => void reader.cancel()
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        // fetch 分片始终基于 ArrayBuffer，这里收窄类型便于下游直接追加到 SourceBuffer / Blob
        if (value) callbacks.onChunk?.(value as Uint8Array<ArrayBuffer>)
      }
      if (controller.signal.aborted) return
      callbacks.onDone?.()
    } catch (error) {
      if (controller.signal.aborted) return
      callbacks.onError?.(error instanceof Error ? error : new Error('网络异常'))
    }
  })()

  return () => {
    controller.abort()
    cancelStream?.()
  }
}

/** 实时语音识别回调，onText 每次返回当前完整识别文本而非新增片段 */
export interface StreamingSpeechRecognitionCallbacks {
  onText: (text: string) => void
  onDone: (text: string) => void
  onError: (error: Error) => void
}

/** 一个实时语音识别连接 */
export interface StreamingSpeechRecognitionSession {
  /** 发送 16kHz 单声道 16 位 PCM 数据 */
  sendAudio: (samples: Int16Array<ArrayBuffer>) => void
  /** 停止采集并通知服务端收尾，尾包结果仍会通过 onText 返回 */
  finish: () => void
  /** 主动取消，不再触发任何回调 */
  cancel: () => void
}

/**
 * 建立 FunASR 2pass 实时语音识别连接（对应后端 WebSocket /audio/asr/ws）。
 * 浏览器 WebSocket 无法自定义 Authorization 请求头，因此通过 token 查询参数鉴权。
 * 在线结果增量拼接；句尾 2pass-offline 结果用于替换为离线纠错文本。
 */
export async function createStreamingSpeechRecognition(
  callbacks: StreamingSpeechRecognitionCallbacks,
): Promise<StreamingSpeechRecognitionSession> {
  const accessToken = getStorage(ACCESS_TOKEN_KEY)
  if (typeof accessToken !== 'string' || !accessToken) {
    throw new Error('登录状态已失效，请重新登录')
  }

  const url = new URL(import.meta.env.VITE_API_BASE_URL ?? '/api', window.location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = `${url.pathname.replace(/\/$/, '')}/audio/asr/ws`
  url.searchParams.set('token', accessToken)

  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    let opened = false
    let ending = false
    let completed = false
    let recognizedText = ''
    let correctedText = ''
    let finishTimer: number | undefined

    const clearFinishTimer = () => {
      if (finishTimer !== undefined) window.clearTimeout(finishTimer)
    }
    const closeSocket = () => {
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close()
      }
    }
    const complete = () => {
      if (completed) return
      completed = true
      clearFinishTimer()
      closeSocket()
      callbacks.onDone(recognizedText)
    }
    const fail = (error: Error) => {
      if (completed) return
      completed = true
      clearFinishTimer()
      closeSocket()
      if (opened) callbacks.onError(error)
      else reject(error)
    }

    socket.onopen = () => {
      try {
        socket.send(JSON.stringify({
          mode: '2pass',
          chunk_size: [5, 10, 5],
          chunk_interval: 10,
          wav_name: 'microphone',
          wav_format: 'pcm',
          audio_fs: 16000,
          is_speaking: true,
          itn: true,
        }))
        opened = true
        resolve({
          sendAudio: (samples) => {
            if (!samples.length || completed || ending) return
            if (socket.readyState !== WebSocket.OPEN) {
              throw new Error('语音识别连接已断开')
            }
            socket.send(samples)
          },
          finish: () => {
            if (completed || ending) return
            ending = true
            if (socket.readyState !== WebSocket.OPEN) {
              fail(new Error('语音识别连接已断开'))
              return
            }
            try {
              socket.send(JSON.stringify({ is_speaking: false }))
              // 旧版 FunASR 没有 is_end 应答，超时后保留已经收到的识别结果并关闭连接。
              finishTimer = window.setTimeout(complete, 5000)
            } catch {
              fail(new Error('结束语音识别失败'))
            }
          },
          cancel: () => {
            if (completed) return
            completed = true
            clearFinishTimer()
            closeSocket()
          },
        })
      } catch {
        fail(new Error('语音识别初始化失败'))
      }
    }

    socket.onmessage = (event) => {
      if (typeof event.data !== 'string' || completed) return
      try {
        const result = JSON.parse(event.data) as {
          mode?: unknown
          text?: unknown
          is_final?: unknown
          is_end?: unknown
          error?: unknown
        }
        if (typeof result.error === 'string' && result.error) {
          throw new Error(result.error)
        }
        if (result.is_end === true) {
          if (result.is_final === false) throw new Error('语音识别收尾失败')
          complete()
          return
        }

        const text = typeof result.text === 'string' ? result.text : ''
        if (result.mode === '2pass-offline' || result.mode === 'offline') {
          correctedText += text
          recognizedText = correctedText
        } else {
          recognizedText += text
        }
        if (text) callbacks.onText(recognizedText)

        if (
          ending
          && result.is_final === true
          && (result.mode === '2pass-offline' || result.mode === 'offline')
        ) {
          complete()
        }
      } catch (error) {
        fail(error instanceof Error ? error : new Error('语音识别响应解析失败'))
      }
    }
    socket.onerror = () => fail(new Error('语音识别连接失败'))
    socket.onclose = (event) => {
      if (completed) return
      if (ending && opened) complete()
      else fail(new Error(event.reason || `语音识别连接已关闭（${event.code}）`))
    }
  })
}
