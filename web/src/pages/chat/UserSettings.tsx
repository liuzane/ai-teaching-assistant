import { useState } from 'react'
import { useDispatch } from 'react-redux'
import { useNavigate } from 'react-router-dom'
import { clearUser } from '@/store/splices/userSlice'
import { clearStorage } from '@/utils/local-storage'
import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY } from '@/consts/request'
import Icon from '@/components/Icon'
import Dropdown from '@/components/Dropdown'
import MessageBox from '@/components/MessageBox'
import UserSettingsDialog from './UserSettingsDialog'

/**
 * 用户操作菜单：以设置图标作为触发器，下拉提供“设置”和“注销”两个菜单项。
 * @returns {JSX.Element} 设置图标与下拉菜单渲染结果
 */
export default function UserSettings() {
  const navigate = useNavigate()
  const dispatch = useDispatch()
  const [settingsOpen, setSettingsOpen] = useState(false)

  /**
   * 退出登录：清除本地存储的访问令牌与刷新令牌，重置 Redux 中的用户信息，
   * 并通过 replace 导航跳转到登录页，避免浏览器回退到受保护页面。
   * @param 无
   * @returns {void} 无返回值
   */
  const handleLogout = () => {
    clearStorage(ACCESS_TOKEN_KEY)
    clearStorage(REFRESH_TOKEN_KEY)
    dispatch(clearUser())
    navigate('/login', { replace: true })
  }

  /**
   * 点击注销菜单：先弹出二次确认框，用户确认后再执行退出登录；取消时不做任何操作。
   * @param 无
   * @returns {Promise<void>} 无返回值
   */
  const handleClickLogout = async () => {
    try {
      await MessageBox.confirm('确定要退出登录吗？', '退出登录', {
        confirmButtonText: '确定退出',
        cancelButtonText: '取消',
      })
    } catch {
      return
    }
    handleLogout()
  }

  return (
    <>
      <Dropdown
        triggerLabel="用户菜单"
        trigger={
          <span className="flex h-8 w-8 items-center justify-center rounded-md text-gray-600 transition-colors cursor-pointer hover:bg-gray-200">
            <Icon type="settings" size={20} />
          </span>
        }
        items={[
          {
            key: 'settings',
            label: '用户设置',
            icon: <Icon type="user" size={16} />,
            onSelect: () => setSettingsOpen(true),
          },
          {
            key: 'logout',
            label: '退出登录',
            icon: <Icon type="logout" size={16} />,
            danger: true,
            onSelect: () => void handleClickLogout(),
          },
        ]}
      />
      <UserSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  )
}
