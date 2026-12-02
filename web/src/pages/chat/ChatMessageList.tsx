import { useEffect, useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import remarkDirective from 'remark-directive'
import { visit } from 'unist-util-visit'
import type { Root } from 'mdast'
import LazyImg from '../../components/LazyImg'
import ChatMessageActions from './ChatMessageActions'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  status: 'streaming' | 'done' | 'error'
  /** 生成阶段提示文本，如"正在检索知识库…""正在生成回答…" */
  text?: string
  /** 知识库检索结果（后端 RETRIEVING_KNOWLEDGE_BASE 的 result） */
  sources?: string
}

interface ChatMessageListProps {
  loading: boolean
  messages: ChatMessage[]
  /** 用户点击编辑按钮时，把该条消息内容回填到输入框 */
  onEditUserMessage?: (content: string) => void
}

/**
 * 消息列表：按角色区分用户/助手气泡，助手消息支持 Markdown 与流式光标
 * @param {ChatMessageListProps} props 组件属性
 * @param {ChatMessage[]} props.messages 当前会话的消息列表
 * @param {(content: string) => void} [props.onEditUserMessage] 用户消息编辑回调
 * @returns {JSX.Element} 消息区渲染结果
 */
export default function ChatMessageList({
  loading,
  messages,
  onEditUserMessage,
}: ChatMessageListProps) {
  const listRef = useRef<HTMLDivElement | null>(null)

  // 内容变化时滚动到底部
  useEffect(() => {
    const el = listRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [messages])

  return (
    <div
      ref={listRef}
      className={`${messages.length > 0 ? '' : ''}flex-1 overflow-y-auto pl-4 pr-2 py-6`}
    >
      {loading ? (
        <div className="flex justify-center items-center h-full">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-300 border-t-slate-600" />
        </div>
      ) : (
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
          {messages.length === 0 && (
            <p className="py-20 text-center text-sm text-gray-400">
              输入问题，开始和 AI 教学助手对话
            </p>
          )}
          {messages.map((message) => {
            const isUser = message.role === 'user'
            const isStreaming = message.status === 'streaming'
            return (
              <div
                key={message.id}
                className={`group flex ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                <div className={`w-full flex flex-col gap-1 ${isUser ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`${isUser ? 'max-w-[80%] p-2' : 'w-full'} rounded-lg text-sm leading-6 break-words ${
                      isUser
                        ? 'whitespace-pre-wrap bg-indigo-600 text-white'
                        : message.status === 'error'
                          ? 'p-2 whitespace-pre-wrap bg-red-50 text-red-600'
                          : 'text-gray-800'
                    }`}
                  >
                    {isUser || message.status === 'error' ? (
                      message.content
                    ) : (
                      <>
                        {message.status === 'streaming' &&
                          !message.content &&
                          message.text && <span className="text-shimmer text-gray-400">{message.text}</span>}

                        {message.content && (
                          <div className="markdown-body">
                            <ReactMarkdown
                              remarkPlugins={[
                                remarkGfm,
                                remarkBreaks,
                                remarkDirective,
                                remarkRelatedLessonImages,
                              ]}
                              components={{ img: (props) => <LazyImg {...props} /> }}
                            >
                              {message.content}
                            </ReactMarkdown>
                          </div>
                        )}

                        {message.sources && (
                          <details className="mt-2 border-t border-gray-200 pt-2">
                            <summary className="cursor-pointer text-xs text-gray-500">
                              知识库检索结果
                            </summary>
                            <pre className="mt-1 max-h-40 overflow-auto rounded bg-gray-50 p-2 text-xs whitespace-pre-wrap text-gray-500">
                              {message.sources}
                            </pre>
                          </details>
                        )}

                        {message.status === 'streaming' && message.content && (
                          <span className="ml-0.5 inline-block animate-pulse text-indigo-500">▍</span>
                        )}
                      </>
                    )}
                  </div>

                  {/* 操作栏 */}
                  {!isStreaming && message.content && (
                    <ChatMessageActions
                      isUser={isUser}
                      content={message.content}
                      streaming={isStreaming}
                      onEdit={isUser ? onEditUserMessage : undefined}
                    />
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * 自定义 remark 插件：把 `:::related-lesson-images … :::` 容器指令
 * 渲染为 `<div class="related-lesson-images">`，并将指令内部的所有图片
 * 直接作为该 div 的子节点。
 *
 * 这样会丢弃原本包裹图片的 <p> 以及图片之间由 remark-breaks 产生的
 * <br>/换行，保证输出的 <img> 之间没有任何换行符：
 *   <div class="related-lesson-images"><img …><img …></div>
 *
 * 依赖 remark-directive 先把 `::: … :::` 解析为 containerDirective 节点，
 * 因此本插件必须放在 remarkDirective 之后执行。
 */
function remarkRelatedLessonImages() {
  return (tree: Root) => {
    visit(tree, 'containerDirective', (node) => {
      const directive = node as {
        name?: string
        children?: unknown[]
        data?: { hName?: string; hProperties?: Record<string, unknown> }
      }
      if (directive.name !== 'related-lesson-images') return

      // 收集指令内的全部图片节点（忽略文本、换行、break 等），
      // 直接替换为 div 的子节点，从而去掉 <p> 与 <br>。
      const images: unknown[] = []
      visit(directive as never, 'image', (img) => {
        images.push(img)
      })

      directive.children = images
      const data = (directive.data ||= {})
      data.hName = 'div'
      data.hProperties = { className: 'related-lesson-images' }
    })
  }
}