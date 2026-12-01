import { useEffect, useState } from 'react'
import Dialog from '@/components/Dialog'
import Input from '@/components/Input'
import Select from '@/components/Select'
import Spinner from '@/components/Spinner'
import { getUserTextbookConfig, updateUserTextbookConfig } from '@/api/user'
import type { UpdateUserTextbookConfigParams } from '@/models/user'

/** 英语教材版本可选项，当前仅“人教版”一项，默认选中 */
const ENGLISH_TEXTBOOK_OPTIONS = [{ value: '人教版', label: '人教版' }]

/**
 * 年级分组：小学（1-6）、初中（7-9）、高中（10-12）三个块级布局，
 * 共用同一个 name 形成一整个单选组，整个表单只能选择一个年级。
 * value 为传给后端的数字，label 为界面展示的中文。
 */
const GRADE_GROUPS: Array<{
  label: string
  items: Array<{ value: number; label: string }>
}> = [
  {
    label: '小学',
    items: [
      { value: 1, label: '一年级' },
      { value: 2, label: '二年级' },
      { value: 3, label: '三年级' },
      { value: 4, label: '四年级' },
      { value: 5, label: '五年级' },
      { value: 6, label: '六年级' },
    ],
  },
  {
    label: '初中',
    items: [
      { value: 7, label: '初一' },
      { value: 8, label: '初二' },
      { value: 9, label: '初三' },
    ],
  },
  {
    label: '高中',
    items: [
      { value: 10, label: '高一' },
      { value: 11, label: '高二' },
      { value: 12, label: '高三' },
    ],
  },
]

interface UserSettingsDialogProps {
  /** 是否显示弹窗 */
  open: boolean
  /** 关闭弹窗回调 */
  onClose: () => void
}

/**
 * 用户设置弹窗：包含用户年级（分组单选）、语文教材版本（只读）、英语教材版本（下拉）三个字段，
 * 打开时回显当前配置，点击保存提交给后端（grade 以数字形式传递）。
 * @param {UserSettingsDialogProps} props 组件属性
 * @returns {JSX.Element} 弹窗渲染结果
 */
export default function UserSettingsDialog({ open, onClose }: UserSettingsDialogProps) {
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [grade, setGrade] = useState<number | null>(null)
  const [englishVersion, setEnglishVersion] = useState<string>('人教版')
  const [gradeError, setGradeError] = useState('')
  const [submitError, setSubmitError] = useState('')

  /**
   * 打开弹窗时拉取当前用户的教材配置并回显；拉取失败不阻塞弹窗，保留默认值。
   */
  useEffect(() => {
    if (!open) return

    let cancelled = false

    // 将状态重置延迟到微任务中执行，避免在 effect 体内同步调用 setState 触发级联渲染
    Promise.resolve().then(() => {
      if (cancelled) return
      setLoading(true)
      setGradeError('')
      setSubmitError('')
    })

    getUserTextbookConfig()
      .then(({ data }) => {
        if (cancelled || !data) return
        if (typeof data.grade === 'number') {
          setGrade(data.grade)
        }
        if (data.englishTextbookVersion) {
          setEnglishVersion(data.englishTextbookVersion)
        }
      })
      .catch(() => {
        // 拉取失败时静默降级为默认值，不打断用户操作
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [open])

  /**
   * 选择年级：更新本地状态并清除该校验错误。
   * @param {number} value 选中的年级数值（1-12）
   * @returns {void} 无返回值
   */
  const handleGradeChange = (value: number) => {
    setGrade(value)
    if (gradeError) setGradeError('')
  }

  /**
   * 英语教材版本下拉变更：rc-select 单选值类型为 string | number | null，统一收敛为字符串。
   * @param {string | number | null} value 选中的英语教材版本
   * @returns {void} 无返回值
   */
  const handleEnglishVersionChange = (value: string | number | null) => {
    setEnglishVersion(value == null ? '人教版' : String(value))
  }

  /**
   * 点击保存：校验年级必选，通过后调用更新接口；成功关闭弹窗，失败展示错误信息。
   * @returns {Promise<void>} 无返回值
   */
  const handleOk = async () => {
    if (grade === null) {
      setGradeError('请选择年级')
      return
    }

    setSaving(true)
    setSubmitError('')
    try {
      const payload: UpdateUserTextbookConfigParams = {
        grade,
        englishTextbookVersion: englishVersion,
      }
      await updateUserTextbookConfig(payload)
      onClose()
    } catch (err) {
      const message = err instanceof Error ? err.message : '保存失败'
      setSubmitError(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      title="用户设置"
      onOk={handleOk}
      onCancel={onClose}
      okText="保存"
      confirmLoading={saving}
      width={560}
    >
      <div className="relative py-1">
        {/* 用户年级：小学/初中/高中三组单选，共用一个单选组 */}
        <div className="mb-5">
          <fieldset>
            <legend className="sr-only">用户年级</legend>
            <div className="space-y-3">
              {GRADE_GROUPS.map((group) => (
                <div key={group.label}>
                  <div className="mb-1 text-sm text-gray-700">{group.label}</div>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {group.items.map((item) => {
                      const checked = grade === item.value
                      return (
                        <label
                          key={item.value}
                          className={`inline-flex cursor-pointer items-center gap-1.5 text-sm transition-colors ${
                            checked ? 'text-blue-600' : 'text-gray-700'
                          }`}
                        >
                          <input
                            type="radio"
                            name="user-grade"
                            value={item.value}
                            checked={checked}
                            onChange={() => handleGradeChange(item.value)}
                            className="h-4 w-4 accent-blue-600"
                          />
                          {item.label}
                        </label>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </fieldset>
          {gradeError && <div className="mt-1 text-xs text-red-500">{gradeError}</div>}
        </div>

        {/* 语文教材版本：只读输入框，固定为统编版 */}
        <div className="mb-5">
          <label className="mb-1 block text-sm text-gray-700" htmlFor="chinese-textbook-version">
            语文教材版本
          </label>
          <Input
            id="chinese-textbook-version"
            value="统编版"
            readOnly
            className="max-w-xs"
          />
          <div className="mt-1 text-xs text-gray-400">语文教材版本固定为统编版，不可修改</div>
        </div>

        {/* 英语教材版本：下拉框，默认人教版 */}
        <div>
          <label className="mb-1 block text-sm text-gray-700" htmlFor="english-textbook-version">
            英语教材版本
          </label>
          <div className="max-w-xs">
            <Select
              id="english-textbook-version"
              value={englishVersion}
              onChange={handleEnglishVersionChange}
              options={ENGLISH_TEXTBOOK_OPTIONS}
            />
          </div>
        </div>

        {submitError && (
          <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-600">{submitError}</div>
        )}
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/70">
            <Spinner size={24} borderWidth={2} />
          </div>
        )}
      </div>
    </Dialog>
  )
}
