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

/**
 * 语音转文字（对应后端 POST /audio/asr，multipart/form-data 上传音频文件）。
 * 暂时仅声明接口，尚未接入调用方。
 * @param file 待识别的音频文件
 * @returns 识别出的文本
 */
export async function automaticSpeechRecognition(file: File): Promise<string> {
  void file
  // TODO: 接入 POST /audio/asr
  throw new Error('语音转文字接口暂未接入')
}
