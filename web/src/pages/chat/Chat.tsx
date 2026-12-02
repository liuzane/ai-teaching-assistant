import { useEffect, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import { useNavigate, useParams } from 'react-router-dom'
import {
  getWorkflowRunDetail,
  sendChatMessageStream,
  stopChatMessage,
  ChatStreamEventType,
} from '@/api/chat'
import {
  deleteConversation,
  getConversationMessages,
  getConversations,
  renameConversation,
} from '@/api/conversation'
import type { RootState } from '@/store'
import ChatHeader from './ChatHeader'
import ChatHistoryList from './ChatHistoryList'
import ChatMessageList, { type ChatMessage } from './ChatMessageList'
import ChatSender from './ChatSender'
import ChatWelcome from './ChatWelcome'
import { ChatContext } from './chatContext'
import type { ConversationListItem } from '@/api/conversation'

/** 打字机吐字间隔（ms） */
const TYPING_INTERVAL = 24
/** 待显示文本超过该长度时加速追字，避免流快于打字造成积压 */
const FAST_THRESHOLD = 50
/** 会话列表每页最多加载条数 */
const CONVERSATION_PAGE_SIZE = 30

let idSeed = 0
/**
 * 生成消息唯一 ID
 * @param 无
 * @returns {string} 由时间戳与自增序号拼接而成的消息 ID
 */
const nextId = () => `msg-${Date.now()}-${idSeed++}`

/**
 * 聊天页根组件：只负责布局、会话状态与后续的依赖注入 / 事件总线，
 * 消息展示、历史列表、输入发送分别交给子组件。
 * @param 无
 * @returns {JSX.Element} 聊天页布局（历史列表 + 消息区 + 输入框）
 */
export default function Chat() {
  const [currentConversation, setCurrentConversation] = useState<ConversationListItem | null>(null)
  const navigate = useNavigate()
  const { conversationId: routeConversationId } = useParams()
  const userInfo = useSelector((state: RootState) => state.user.userInfo)!

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [messagesLoading, setMessagesLoading] = useState(false)
  /** 历史会话列表 */
  const [conversationList, setConversationList] = useState<ConversationListItem[]>([])
  const [conversationLoading, setConversationLoading] = useState(true)
  const [conversationFailed, setConversationFailed] = useState(false)
  /** 会话列表是否还有下一页 */
  const [conversationHasMore, setConversationHasMore] = useState(false)
  /** 是否正在加载下一页会话 */
  const [conversationLoadingMore, setConversationLoadingMore] = useState(false)
  /** 小屏（<1024px）下历史会话抽屉是否展开 */
  const [sidebarOpen, setSidebarOpen] = useState(false)
  /** 会话列表请求序号，用于丢弃过期响应 */
  const conversationListRequestIdRef = useRef(0)
  /** 加载更多请求互斥标记，避免滚动重复触发 */
  const conversationLoadingMoreRef = useRef(false)

  /** 激活会话 ID 直接从路由参数派生，无需额外 state 同步 */
  const activeHistoryId = routeConversationId ?? null

  /** 已收到但尚未“打”出来的文本 */
  const pendingRef = useRef('')
  /** SSE 是否已全部接收完成 */
  const streamEndedRef = useRef(false)
  /** 本次回复是否收到过流式文本片段 */
  const receivedTextRef = useRef(false)
  const typingTimerRef = useRef<number | null>(null)
  const abortRef = useRef<(() => void) | null>(null)
  const assistantIdRef = useRef<string | null>(null)
  const conversationIdRef = useRef<string | undefined>(undefined)
  /** 历史消息请求序号，用于丢弃过期响应 */
  const historyRequestIdRef = useRef(0)

  /**
   * 拉取历史会话列表
   * 使用 requestId 丢弃过期响应，避免并发覆盖
   * @returns {Promise<ConversationListItem[]>} 本次请求得到的会话列表
   */
  const loadConversationList = async (): Promise<ConversationListItem[]> => {
    const requestId = conversationListRequestIdRef.current + 1
    conversationListRequestIdRef.current = requestId

    try {
      const { data, success } = await getConversations({ limit: CONVERSATION_PAGE_SIZE })
      if (requestId !== conversationListRequestIdRef.current) return []
      setConversationLoading(false)
      const list = success ? data.data ?? [] : []
      setConversationList(list)
      setConversationHasMore(success ? Boolean(data.hasMore) : false)
      setConversationFailed(!success)
      return list
    } catch {
      if (requestId !== conversationListRequestIdRef.current) return []
      setConversationLoading(false)
      setConversationList([])
      setConversationHasMore(false)
      setConversationFailed(true)
      return []
    }
  }

  /**
   * 滚动到底部时加载下一页会话，按 lastId 游标追加
   * @returns {Promise<void>} 请求结束后解析；无下一页或正在加载时直接跳过
   */
  const loadMoreConversations = async () => {
    if (conversationLoadingMoreRef.current || !conversationHasMore) return
    const last = conversationList[conversationList.length - 1]
    if (!last) return

    const requestId = conversationListRequestIdRef.current
    conversationLoadingMoreRef.current = true
    setConversationLoadingMore(true)
    try {
      const { data, success } = await getConversations({
        lastId: last.id,
        limit: CONVERSATION_PAGE_SIZE,
      })
      // 期间触发过刷新，丢弃本次分页结果
      if (requestId !== conversationListRequestIdRef.current) return
      if (!success) return
      const next = data.data ?? []
      setConversationList((prev) => {
        const existing = new Set(prev.map((item) => item.id))
        return [...prev, ...next.filter((item) => !existing.has(item.id))]
      })
      setConversationHasMore(Boolean(data.hasMore))
    } catch {
      // 加载更多失败时保留现有列表，滚动可重试
    } finally {
      conversationLoadingMoreRef.current = false
      setConversationLoadingMore(false)
    }
  }

  /**
   * 停止流式输出
   * 清理打字机定时器、待显示文本与当前助手消息标记，并把 streaming 复位为 false。
   * @param 无
   * @returns {void} 无返回值
   */
  const stopStream = () => {
    if (typingTimerRef.current !== null) {
      clearInterval(typingTimerRef.current)
      typingTimerRef.current = null
    }
    abortRef.current = null
    assistantIdRef.current = null
    pendingRef.current = ''
    receivedTextRef.current = false
    setStreaming(false)
  }

  /**
   * 局部更新当前正在生成的助手消息
   * @param {(msg: ChatMessage) => ChatMessage} patch 接收旧消息、返回新消息的更新函数
   * @returns {void} 无返回值；当前无进行中的助手消息时直接跳过
   */
  const patchAssistant = (patch: (msg: ChatMessage) => ChatMessage) => {
    const id = assistantIdRef.current
    if (!id) return
    setMessages((prev) => prev.map((m) => (m.id === id ? patch(m) : m)))
  }

  /**
   * 打字机主循环：按固定节奏把 pendingRef 中的文本追加到当前回复上
   * @param 无
   * @returns {void} 无返回值；流结束且文本全部打完后自动收尾并停止循环
   */
  const startTypingLoop = () => {
    typingTimerRef.current = window.setInterval(() => {
      const pending = pendingRef.current
      if (!pending) {
        // 流已结束且文本全部打完 -> 收尾
        if (streamEndedRef.current) {
          patchAssistant((m) => ({ ...m, status: 'done', stage: undefined }))
          stopStream()
        }
        return
      }
      const take = pending.length > FAST_THRESHOLD ? Math.ceil(pending.length / 8) : 1
      const typed = pending.slice(0, take)
      pendingRef.current = pending.slice(take)
      patchAssistant((m) => ({ ...m, content: m.content + typed }))
    }, TYPING_INTERVAL)
  }

  /**
   * 本地中断当前流并复位生成状态：仅断开 SSE 与打字机，不调用后端停止接口。
   * 用于切换/离开会话等“只是不再展示”的场景。
   * @param 无
   * @returns {void} 无返回值
   */
  const abortLocalStream = () => {
    abortRef.current?.()
    patchAssistant((m) => ({ ...m, status: 'done', stage: undefined }))
    stopStream()
  }

  /**
   * 主动停止当前回复生成：先在本地中断，再调用后端停止接口终止 Dify 任务。
   * 用于用户点击停止按钮、或生成中重新发送等需要真正终止生成的场景。
   * @param 无
   * @returns {void} 无返回值
   */
  const handleStop = () => {
    const conversationId = conversationIdRef.current
    // 先中断本地 SSE 与打字机，避免远端停止前继续写入
    abortLocalStream()
    if (conversationId) {
      void stopChatMessage(conversationId).catch(() => {
        // 停止接口失败时前端已复位，忽略即可
      })
    }
  }

  /**
   * 加载指定会话的问答记录，并切换为当前会话
   * @param {string} conversationId 会话 ID
   * @returns {Promise<void>} 请求结束后解析；失败时把错误信息渲染为一条助手消息
   */
  const loadMessages = async (conversationId: string) => {
    const requestId = historyRequestIdRef.current + 1
    historyRequestIdRef.current = requestId

    conversationIdRef.current = conversationId
    setMessages([])
    setMessagesLoading(true)

    try {
      const [{ data, success }, workflowRunResponse] = await Promise.all([
        getConversationMessages({
          conversationId,
          limit: 100,
        }),
        // 状态记录可能已过期，不影响历史消息展示
        getWorkflowRunDetail(conversationId).catch(() => null),
      ])
      if (requestId !== historyRequestIdRef.current) return
      if (!success) throw new Error('接口返回失败')

      const conversationMessages = data.data ?? []
      const latestMessage = conversationMessages.at(-1)
      /** 最新一次工作流的运行状态（仅对最后一条消息有效，历史消息沿用 item 自身状态） */
      const latestWorkflowStatus = workflowRunResponse?.data.status
      const latestWorkflowError = workflowRunResponse?.data.error ?? undefined
      const isLatestRunning = latestWorkflowStatus === 'running'
      const chatMessages: ChatMessage[] = []
      for (const item of conversationMessages) {
        const isLatest = item.id === latestMessage?.id
        chatMessages.push({
          id: `${item.id}-user`,
          role: 'user',
          content: item.query,
          status: 'done',
        })

        // 优先展示已有回答；无回答时按工作流运行状态兜底
        let assistantContent: string
        let assistantStatus: ChatMessage['status'] =
          item.status === 'error' ? 'error' : 'done'
        if (item.answer) {
          assistantContent = item.answer
        } else if (isLatest && latestWorkflowStatus) {
          switch (latestWorkflowStatus) {
            case 'running':
              // 仍在生成，留空由流式输出 / 轮询刷新填充
              assistantContent = ''
              break
            case 'stopped':
              assistantContent = '已停止生成'
              break
            case 'failed':
              // 优先取工作流错误，其次取消息记录错误，最后兜底无回复
              assistantContent = latestWorkflowError || item.error || '（无回复）'
              assistantStatus = 'error'
              break
            case 'partial-succeeded':
            case 'paused':
              assistantContent = '（无回复）'
              break
            default:
              assistantContent = item.error || '（无回复）'
              break
          }
        } else {
          assistantContent = item.error || '（无回复）'
        }

        chatMessages.push({
          id: `${item.id}-assistant`,
          role: 'assistant',
          content: assistantContent,
          status: assistantStatus,
        })
      }
      setMessages(chatMessages)

      if (isLatestRunning && latestMessage) {
        assistantIdRef.current = `${latestMessage.id}-assistant`
        patchAssistant((message) => ({
          ...message,
          status: 'streaming',
          stage: '内容生成中',
        }))

        const pollWorkflowRun = async (): Promise<void> => {
          if (requestId !== historyRequestIdRef.current) return
          try {
            const { data: workflowRun } = await getWorkflowRunDetail(conversationId)
            if (requestId !== historyRequestIdRef.current) return
            if (workflowRun.status === 'running') {
              window.setTimeout(() => void pollWorkflowRun(), 3000)
              return
            }
            await loadMessages(conversationId)
          } catch {
            // 状态查询失败时停止轮询，保留当前消息
          }
        }
        window.setTimeout(() => void pollWorkflowRun(), 3000)
      }
    } catch (error) {
      if (requestId !== historyRequestIdRef.current) return
      setMessages([
        {
          id: `history-error-${requestId}`,
          role: 'assistant',
          status: 'error',
          content: `加载历史对话失败：${error instanceof Error ? error.message : '网络异常'}`,
        },
      ])
    } finally {
      if (requestId === historyRequestIdRef.current) {
        setMessagesLoading(false)
      }
    }
  }

  /**
   * 点击历史对话：切换路由，由路由参数驱动 activeHistoryId 更新，
   * 进而触发 ChatHistoryList 匹配后写入 context
   * @param {ConversationListItem} item 被点击的历史会话
   * @returns {void} 无返回值；生成中切换仅在本地断开当前流，不调用后端停止接口
   */
  const handleSelectHistory = (item: ConversationListItem) => {
    if (streaming) abortLocalStream()
    setSidebarOpen(false)
    navigate(`/chat/${item.id}`)
  }

  /**
   * 编辑已发送的用户消息：把内容回填到输入框，用户修改后可重新发送
   * @param {string} content 被编辑消息的原始文本
   * @returns {void} 无返回值
   */
  const handleEditUserMessage = (content: string) => {
    setInput(content)
  }

  /**
   * 新建对话：清空当前会话状态，首条消息发送时再由后端创建会话
   * @param 无
   * @returns {void} 无返回值；正在生成回复时先停止再新建
   */
  const handleCreateConversation = () => {
    if (streaming) handleStop()
    // 丢弃可能仍在返回的历史消息响应
    historyRequestIdRef.current += 1
    conversationIdRef.current = undefined
    setCurrentConversation(null)
    setMessages([])
    setInput('')
    setMessagesLoading(false)
    setSidebarOpen(false)
    navigate('/chat')
  }

  /** 重命名后同步列表与当前会话标题 */
  const handleRenameConversation = async (item: ConversationListItem, name: string) => {
    const { data: newName } = await renameConversation(item.id, name)
    const renamed = { ...item, name: newName || name }
    setConversationList((prev) => prev.map((conv) => (conv.id === item.id ? renamed : conv)))
    if (conversationIdRef.current === item.id) {
      setCurrentConversation(renamed)
    }
  }

  /** 删除后移除列表项；删除当前会话时回到新对话页 */
  const handleDeleteConversation = async (item: ConversationListItem) => {
    await deleteConversation(item.id)
    setConversationList((prev) => prev.filter((conv) => conv.id !== item.id))
    if (conversationIdRef.current === item.id) {
      handleCreateConversation()
    }
  }

  /**
   * 发送当前输入并启动流式回复
   * 先追加用户消息与占位的助手消息，再发起 SSE 请求，由打字机循环逐字渲染回复。
   * @param 无（读取组件内的 input 状态作为提问内容）
   * @returns {void} 无返回值；输入为空或用户信息未就绪时直接返回；生成中发送会先停止上一条回复
   */
  const handleSend = () => {
    const query = input.trim()
    if (!query || !userInfo.id) return

    // 生成中继续发送：先停止上一条回复，再开始新一轮
    if (streaming) handleStop()

    const userMessage: ChatMessage = {
      id: nextId(),
      role: 'user',
      content: query,
      status: 'done',
    }
    const assistantMessage: ChatMessage = {
      id: nextId(),
      role: 'assistant',
      content: '',
      status: 'streaming',
      stage: '正在思考…',
    }
    assistantIdRef.current = assistantMessage.id
    setMessages((prev) => [...prev, userMessage, assistantMessage])
    setInput('')
    setStreaming(true)
    pendingRef.current = ''
    streamEndedRef.current = false
    receivedTextRef.current = false

    abortRef.current = sendChatMessageStream(
      { query, conversationId: conversationIdRef.current },
      {
        onEvent: (event) => {
          switch (event.type) {
            // 工作流开始：记录会话，用于下一轮续接
            case ChatStreamEventType.WORKFLOW_STARTED:
              if (event.conversationId) {
                const isNew = !conversationIdRef.current
                conversationIdRef.current = event.conversationId
                if (isNew) {
                  // 首轮对话会新建会话，同步路由后 activeHistoryId 自动更新为新会话
                  navigate(`/chat/${event.conversationId}`, { replace: true })
                  // 会话已在后端创建，立即刷新历史列表使其出现
                  loadConversationList()
                }
              }
              break
            
            // 意图识别阶段
            case ChatStreamEventType.INTENT_RECOGNITION_STARTED:
              patchAssistant((m) => ({ ...m, stage: '正在识别意图…' }))
              break

            case ChatStreamEventType.INTENT_RECOGNITION_FINISHED:
              patchAssistant((m) => ({ ...m, stage: undefined }))
              break

            // 知识库检索阶段
            case ChatStreamEventType.KNOWLEDGE_RETRIEVAL_STARTED:
              patchAssistant((m) => ({ ...m, stage: '正在检索知识库…' }))
              break

            case ChatStreamEventType.KNOWLEDGE_RETRIEVAL_FINISHED:
              patchAssistant((m) => ({
                ...m,
                stage: '正在整理回答…',
                sources: event.result || m.sources,
              }))
              break

            // LLM 节点开始产出
            case ChatStreamEventType.TEXT_STARTED:
              patchAssistant((m) => ({ ...m, stage: '正在生成回答…' }))
              break

            // LLM 节点结束：若未收到任何流式片段，用节点完整输出兜底
            case ChatStreamEventType.TEXT_FINISHED:
              patchAssistant((m) => ({ ...m, stage: undefined }))
              if (!receivedTextRef.current && event.text) {
                pendingRef.current += event.text
                receivedTextRef.current = true
              }
              break

            // 流式文本增量
            case ChatStreamEventType.MESSAGE:
              if (event.text) {
                pendingRef.current += event.text
                receivedTextRef.current = true
              }
              break

            // 工作流结束
            case ChatStreamEventType.WORKFLOW_FINISHED:
              streamEndedRef.current = true
              patchAssistant((m) => ({ ...m, stage: undefined }))
              break
          }
        },
        onDone: (conversationId) => {
          if (conversationId) {
            conversationIdRef.current = conversationId
          }
          streamEndedRef.current = true
          patchAssistant((m) => ({ ...m, stage: undefined }))
        },
        onError: (error) => {
          pendingRef.current = ''
          patchAssistant((m) => ({
            ...m,
            status: 'error',
            stage: undefined,
            content: m.content || `请求出错：${error.message}`,
          }))
          stopStream()
        },
      },
    )
    startTypingLoop()
  }

  useEffect(() => {
    const init = async () => {
      const list = await loadConversationList()
      if (routeConversationId) {
        const target = list.find((item) => item.id === routeConversationId)
        if (target) {
          setCurrentConversation(target)
        }
      }
    }
    init()

    // 卸载时中断请求并停止打字机
    return () => {
      abortRef.current?.()
      historyRequestIdRef.current += 1
      if (typingTimerRef.current !== null) {
        clearInterval(typingTimerRef.current)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 监听 context 中的 currentConversation 变化，才请求对话详情接口
  useEffect(() => {
    if (!currentConversation?.id || !userInfo.id) return
    // 当前会话已在展示或正在创建（新建会话会同步更新路由），无需重复拉取
    if (currentConversation.id === conversationIdRef.current) return
    void loadMessages(currentConversation.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentConversation?.id, userInfo.id])

  return (
    <ChatContext.Provider value={{ currentConversation, setCurrentConversation }}>
      <div className="flex h-screen">
        <ChatHistoryList
          items={conversationList}
          loading={conversationLoading}
          failed={conversationFailed}
          activeId={activeHistoryId}
          onSelect={handleSelectHistory}
          onRename={handleRenameConversation}
          onDelete={handleDeleteConversation}
          actionsDisabled={messagesLoading}
          onCreate={handleCreateConversation}
          hasMore={conversationHasMore}
          loadingMore={conversationLoadingMore}
          onLoadMore={() => void loadMoreConversations()}
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          username={userInfo?.username}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <ChatHeader
            username={userInfo?.username}
            conversationName={currentConversation?.name}
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            onCreate={handleCreateConversation}
          />

          {messagesLoading || messages.length > 0 ? (
            <ChatMessageList
              loading={messagesLoading}
              messages={messages}
              onEditUserMessage={handleEditUserMessage}
            />
          ) : (
            <ChatWelcome />
          )}

          <ChatSender
            value={input}
            onChange={setInput}
            onSubmit={handleSend}
            streaming={streaming}
            onStop={handleStop}
            disabled={messagesLoading || !userInfo.id}
          />

          <p className="mt-auto mb-1 text-center text-xs text-gray-500">内容由 AI 生成，请核查重要信息。</p>
        </div>
      </div>
    </ChatContext.Provider>
  )
}
