import type { Response } from '@/models/common'
import type { RefreshResponse } from '@/models/user'
import { getStorage, setStorage } from '@/utils/local-storage'
import {
  ACCESS_TOKEN_KEY,
  AUTH_WHITE_LIST,
  REFRESH_TOKEN_KEY,
  SUCCESS_CODE,
} from '@/consts/request'

const BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? '/api'
const DEFAULT_TIMEOUT = 15000

export interface RequestConfig {
  url: string
  method?: string
  params?: object
  data?: unknown
  headers?: HeadersInit
  responseType?: 'json' | 'blob' | 'arraybuffer' | 'stream'
  timeout?: number
  signal?: AbortSignal
  /** 标记为刷新 Token 请求：命中 401 时不再触发刷新，避免死循环 */
  _isRefreshRequest?: boolean
  /** 标记请求已因 401 重试过，避免重复刷新死循环 */
  _retry?: boolean
}

/** 是否正在刷新 Token */
let isRefreshing = false

/** Token 刷新期间暂存的请求队列 */
let pendingQueue: Array<{
  resolve: (token: string) => void
  reject: (error: unknown) => void
}> = []

/** 刷新成功/失败后统一释放队列 */
function flushQueue(error: unknown, token: string | null) {
  pendingQueue.forEach(({ resolve, reject }) => {
    if (error) {
      reject(error)
    } else {
      resolve(token as string)
    }
  })
  pendingQueue = []
}

function isAuthWhite(url: string): boolean {
  const path = url.split('?')[0]
  return AUTH_WHITE_LIST.some((whitePath) => path.endsWith(whitePath))
}

function buildUrl(config: RequestConfig): string {
  const search = new URLSearchParams()
  const entries = Object.entries(config.params ?? {}) as Array<[string, unknown]>
  entries.forEach(([key, value]) => {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      search.set(key, String(value))
    }
  })

  const query = search.toString()
  const separator = config.url.includes('?') ? '&' : '?'
  return `${BASE_URL}${config.url}${query ? `${separator}${query}` : ''}`
}

function createHeaders(url: string, init?: HeadersInit): Headers {
  const headers = new Headers(init)
  const accessToken = getStorage(ACCESS_TOKEN_KEY)

  if (!isAuthWhite(url) && typeof accessToken === 'string' && accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`)
  }
  return headers
}

function withAccessToken(config: RequestConfig, token: string): RequestConfig {
  const headers = new Headers(config.headers)
  headers.set('Authorization', `Bearer ${token}`)
  return { ...config, headers }
}

/** 使用 AbortController 同时支持调用方中止和请求超时 */
async function fetchResponse(config: RequestConfig): Promise<globalThis.Response> {
  const controller = new AbortController()
  const timeout = config.timeout ?? DEFAULT_TIMEOUT
  let didTimeout = false
  let timeoutId: ReturnType<typeof setTimeout> | undefined
  const abort = () => controller.abort()

  if (config.signal?.aborted) {
    controller.abort()
  } else {
    config.signal?.addEventListener('abort', abort, { once: true })
  }

  if (timeout > 0) {
    timeoutId = setTimeout(() => {
      didTimeout = true
      controller.abort()
    }, timeout)
  }

  try {
    const headers = createHeaders(config.url, config.headers)
    if (config.data !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }

    return await fetch(buildUrl(config), {
      method: config.method ?? 'GET',
      headers,
      body: config.data === undefined ? undefined : JSON.stringify(config.data),
      signal: controller.signal,
    })
  } catch (error) {
    if (didTimeout) {
      throw new Error(`timeout of ${timeout}ms exceeded`, { cause: error })
    }
    throw error
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId)
    config.signal?.removeEventListener('abort', abort)
  }
}

/** 调用 /auth/refresh 换取新的 Access Token */
async function refreshAccessToken(): Promise<string> {
  const refreshToken = getStorage(REFRESH_TOKEN_KEY)
  if (typeof refreshToken !== 'string' || !refreshToken) {
    throw new Error('Refresh token is missing')
  }

  const response = await request<Response<RefreshResponse>>({
    url: '/auth/refresh',
    method: 'POST',
    data: { refreshToken },
    _isRefreshRequest: true,
  })
  const newAccessToken = response.data.accessToken
  setStorage(ACCESS_TOKEN_KEY, newAccessToken)
  return newAccessToken
}

async function handleUnauthorized<T>(config: RequestConfig): Promise<T> {
  // 白名单接口（登录/刷新）或刷新请求自身的 401：直接抛出，防止刷新死循环
  if (isAuthWhite(config.url) || config._isRefreshRequest) {
    throw new Error('Request failed with status code 401')
  }

  // 已重试过的请求仍然 401，不再重试
  if (config._retry) {
    throw new Error('Unauthorized')
  }
  config._retry = true

  // Token 正在刷新中：当前请求进入队列，待刷新完成后携带新 Token 重放
  if (isRefreshing) {
    return new Promise<T>((resolve, reject) => {
      pendingQueue.push({
        resolve: (token: string) => {
          resolve(execute<T>(withAccessToken(config, token)))
        },
        reject,
      })
    })
  }

  // 首个 401 请求触发刷新流程
  isRefreshing = true
  try {
    const newToken = await refreshAccessToken()
    flushQueue(null, newToken)
    return await execute<T>(withAccessToken(config, newToken))
  } catch (refreshError) {
    // 刷新失败：拒绝所有排队请求，由业务方统一处理
    flushQueue(refreshError, null)
    throw refreshError
  } finally {
    isRefreshing = false
  }
}

async function execute<T>(config: RequestConfig): Promise<T> {
  let response: globalThis.Response
  try {
    response = await fetchResponse(config)
  } catch (error) {
    throw new Error(error instanceof Error && error.message ? error.message : 'Network error', {
      cause: error,
    })
  }

  if (response.status === 401) {
    return handleUnauthorized<T>(config)
  }
  if (!response.ok) {
    throw new Error(`Request failed with status code ${response.status}`)
  }

  // 流式请求：返回原生 Response，由调用方读取 response.body
  if (config.responseType === 'stream') {
    return response as T
  }
  if (config.responseType === 'blob') {
    return (await response.blob()) as T
  }
  if (config.responseType === 'arraybuffer') {
    return (await response.arrayBuffer()) as T
  }

  const result = (await response.json()) as Response<unknown>
  if (result.code === SUCCESS_CODE) {
    result.success = true
    return result as T
  }
  throw new Error(result.msg || 'Request failed')
}

export function request<T = unknown>(config: RequestConfig): Promise<T> {
  return execute<T>(config)
}
