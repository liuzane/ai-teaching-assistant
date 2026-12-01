export interface LoginParams {
  username: string
  password: string
}

export interface LoginResponse {
  accessToken: string
  refreshToken: string
}

export interface RefreshParams {
  refreshToken: string
}

export interface RefreshResponse {
  accessToken: string
}

export interface UserInfoResponse {
  id: string
  username: string
  email: string
  role: string
  phone: string
  menus: string[]
}

/** 用户教材配置：年级 1-12，语文/英语教材版本 */
export interface UserTextbookConfig {
  /** 年级：1-12，分别对应小学一年级到高三 */
  grade: number | null
  /** 语文教材版本，固定为“统编版” */
  chineseTextbookVersion: string
  /** 英语教材版本，如“人教版” */
  englishTextbookVersion: string
}

/** 更新用户教材配置的请求参数：语文教材版本由后端写死，前端无需传入 */
export type UpdateUserTextbookConfigParams = Omit<UserTextbookConfig, 'chineseTextbookVersion'>