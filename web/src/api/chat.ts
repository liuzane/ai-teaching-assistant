import { ACCESS_TOKEN_KEY } from '@/consts/request'
import type { Response } from '@/models/common'
import { getStorage } from '@/utils/local-storage'
import { request } from '@/utils/request'

export interface ChatStreamParams {
  query: string
  conversationId?: string
}

/**
 * 后端 DifyServiceImpl 翻译后的事件类型（字符串枚举，供前后端对齐）：
 * - WORKFLOW_STARTED                 工作流开始（携带 conversationId / messageId）
 * - RETRIEVING_MATERIALS             检索资料中（意图识别阶段）
 * - RETRIEVING_KNOWLEDGE_BASE        检索知识库中（仅在知识库节点开始时触发）
 * - GENERATING_CONTENT_STARTED       LLM 生成内容节点开始
 * - GENERATING_CONTENT_FINISHED      LLM 生成内容节点完成（携带该节点的完整 text）
 * - MESSAGE                          流式文本增量（answer）
 * - WORKFLOW_FINISHED                工作流结束
 */
/**
 * 事件类型常量表（const enum 模式：对象 + 派生 type，兼容 erasableSyntaxOnly）
 */
export const ChatStreamEventType = {
  WORKFLOW_STARTED: 'WORKFLOW_STARTED',
  RETRIEVING_MATERIALS: 'RETRIEVING_MATERIALS',
  RETRIEVING_KNOWLEDGE_BASE: 'RETRIEVING_KNOWLEDGE_BASE',
  GENERATING_CONTENT_STARTED: 'GENERATING_CONTENT_STARTED',
  GENERATING_CONTENT_FINISHED: 'GENERATING_CONTENT_FINISHED',
  MESSAGE: 'MESSAGE',
  WORKFLOW_FINISHED: 'WORKFLOW_FINISHED',
} as const
export type ChatStreamEventType = typeof ChatStreamEventType[keyof typeof ChatStreamEventType]

const KNOWN_EVENT_TYPES = new Set<string>(Object.values(ChatStreamEventType))

export interface ChatStreamEvent {
  type: ChatStreamEventType
  /** MESSAGE 的增量文本 / GENERATING_CONTENT_FINISHED 的完整文本 */
  text?: string
  /** 知识库检索结果 */
  result?: string
  conversationId?: string
  messageId?: string
  createdAt?: string
}

export interface ChatStreamCallbacks {
  /** 收到一个后端事件 */
  onEvent: (event: ChatStreamEvent) => void
  /** 流接收完毕（conversationId 用于下一轮对话续接） */
  onDone: (conversationId?: string) => void
  /** 请求或流出错 */
  onError: (error: Error) => void
}

function readString(payload: Record<string, unknown>, key: string): string | undefined {
  const value = payload[key]
  return typeof value === 'string' ? value : undefined
}

/** 知识库检索结果可能是数组，统一序列化为可展示的文本 */
function readResult(payload: Record<string, unknown>): string | undefined {
  const value = payload.result
  if (typeof value === 'string') return value
  if (value === undefined || value === null) return undefined
  return JSON.stringify(value, null, 2)
}

/**
 * 解析单条 SSE data 负载。
 * 后端统一输出 `{ type, ...data }` 的 JSON；同时兼容 [DONE] 与纯文本。
 * @returns 无法识别的事件返回 null
 */
function parseSseData(raw: string): ChatStreamEvent | null {
  if (raw === '[DONE]') {
    return { type: ChatStreamEventType.WORKFLOW_FINISHED }
  }
  try {
    const payload = JSON.parse(raw) as Record<string, unknown>
    const type = readString(payload, 'type')
    if (!type || !KNOWN_EVENT_TYPES.has(type)) {
      return null
    }
    return {
      type: type as ChatStreamEventType,
      text: readString(payload, 'text'),
      result: readResult(payload),
      conversationId: readString(payload, 'conversationId'),
      messageId: readString(payload, 'messageId'),
      createdAt: readString(payload, 'createdAt'),
    }
  } catch (error) {
    // 非 JSON：按纯文本增量处理
    if (error instanceof SyntaxError) {
      return { type: ChatStreamEventType.MESSAGE, text: raw }
    }
    throw error
  }
}

/**
 * 调用 GET /chat/messages（SSE 流式接口）。
 * 使用 fetch 而非 EventSource，以便携带 Authorization 头。
 * @returns 中止函数，调用后中断流
 */
export function sendChatMessageStream(
  params: ChatStreamParams,
  callbacks: ChatStreamCallbacks,
): () => void {
  const controller = new AbortController()

  const search = new URLSearchParams({ query: params.query })
  if (params.conversationId) {
    search.set('conversationId', params.conversationId)
  }

  const baseURL: string = import.meta.env.VITE_API_BASE_URL ?? '/api'
  const token = getStorage(ACCESS_TOKEN_KEY)

  void (async () => {
    try {
      const response = await fetch(`${baseURL}/dify/chat-messages?${search.toString()}`, {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          ...(typeof token === 'string' && token
            ? { Authorization: `Bearer ${token}` }
            : {}),
        },
        signal: controller.signal,
      })

      if (!response.ok || !response.body) {
        throw new Error(`请求失败（HTTP ${response.status}）`)
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder('utf-8')
      let buffer = ''
      let conversationId: string | undefined
      let finished = false

      while (!finished) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')

        // SSE 事件以空行分隔
        const blocks = buffer.split('\n\n')
        buffer = blocks.pop() ?? ''

        for (const block of blocks) {
          const data = block
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart())
            .join('\n')
          if (!data) continue

          const event = parseSseData(data)
          if (!event) continue

          if (event.conversationId) {
            conversationId = event.conversationId
          }
          callbacks.onEvent(event)

          if (event.type === ChatStreamEventType.WORKFLOW_FINISHED) {
            finished = true
            break
          }
        }
      }

      if (finished) {
        void reader.cancel()
      }
      callbacks.onDone(conversationId)
    } catch (error) {
      if (controller.signal.aborted) return
      callbacks.onError(error instanceof Error ? error : new Error('网络异常'))
    }
  })()

  return () => controller.abort()
}

/**
 * 工作流执行情况（对应后端 GET /dify/chat-messages/status，转发 Dify GET /workflows/run/{workflow_run_id}）。
 * 后端仅返回前端需要的字段。
 */
export interface WorkflowRunDetail {
  /**
   * 执行状态：
   * running 执行中 / succeeded 成功 / failed 失败 /
   * stopped 手动停止 / partial-succeeded 部分成功 / paused 等待人工介入
   */
  status: string
  /** 失败时的错误消息，可能为 null */
  error: string | null
  /** 总耗时（秒），不含暂停时间，可能为 null */
  elapsedTime: number | null
  /** 创建时间（秒级 Unix 时间戳） */
  createdAt: number
  /** 结束时间（秒级 Unix 时间戳），可能为 null */
  finishedAt: number | null
}

/**
 * 查询工作流执行情况。前端只需传 conversationId，后端会从 Redis 反查 workflowRunId。
 * GET /dify/workflows/run/detail
 */
export function getWorkflowRunDetail(conversationId: string) {
  return request<Response<WorkflowRunDetail>>({
    url: '/dify/workflows/run/detail',
    method: 'GET',
    params: { conversationId },
  })
}

/**
 * 停止对话消息生成（仅 streaming 模式有效）。前端只需传 conversationId，
 * 后端会从 Redis 反查 taskId，并以当前登录用户作为 user 调用 Dify 停止接口。
 * POST /dify/chat-messages/stop
 */
export function stopChatMessage(conversationId: string) {
  return request<Response<string>>({
    url: '/dify/chat-messages/stop',
    method: 'POST',
    params: { conversationId },
  })
}

/**
 * 文字转语音（对应后端 POST /dify/text-to-audio）。
 * 接口直接返回音频二进制，axios 拦截器会按统一 Result 结构解析，因此这里使用 fetch。
 * @param text 要合成的文本
 * @param voice 音色，不传则使用 Dify 应用配置的默认音色
 * @returns 音频 Blob 的 Object URL，使用完毕后需调用 URL.revokeObjectURL 释放
 */
export async function textToAudio(text: string, voice?: string): Promise<string> {
  const baseURL: string = import.meta.env.VITE_API_BASE_URL ?? '/api'
  const token = getStorage(ACCESS_TOKEN_KEY)

  const response = await fetch(`${baseURL}/dify/text-to-audio`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(typeof token === 'string' && token
        ? { Authorization: `Bearer ${token}` }
        : {}),
    },
    body: JSON.stringify({ text, ...(voice ? { voice } : {}) }),
    signal: AbortSignal.timeout(5 * 60 * 1000),
  })

  if (!response.ok) {
    throw new Error(`语音合成失败（HTTP ${response.status}）`)
  }

  const blob = await response.blob()
  return URL.createObjectURL(blob)
}
