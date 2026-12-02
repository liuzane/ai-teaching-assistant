/**
 * 聊天页欢迎引导：尚未产生消息时展示的空状态
 * @param 无
 * @returns {JSX.Element} 欢迎引导渲染结果
 */
export default function ChatWelcome() {
  return (
    <div className="flex flex-col items-center justify-center overflow-y-auto mt-[10vh] py-10">
      <img src="/favicon.svg" alt="AI 教学助手" className="h-16 w-16" />
      <h1 className="mt-6 text-center text-2xl font-semibold text-gray-800">
        嗨！今天想弄懂哪一课？
      </h1>
      <p className="mt-3 max-w-2xl text-center text-sm leading-6 text-gray-500">
        说出课文标题或者内容，我来帮你找到教材里的对应内容，一点点讲明白。
      </p>
    </div>
  )
}
