import { request } from '@/utils/request'

// Types
import type { Response } from '@/models/common'
import type {
  LoginParams,
  LoginResponse,
  RefreshParams,
  RefreshResponse,
  UserTextbookConfig,
  UpdateUserTextbookConfigParams,
  UserInfoResponse
} from '@/models/user'


export function login(data: LoginParams) {
  return request<Response<LoginResponse>>({
    url: '/auth/login',
    method: 'POST',
    data,
  })
}

export function getUserInfo() {
  return request<Response<UserInfoResponse>>({
    url: '/user/info',
    method: 'GET',
  })
}

export function refresh(data: RefreshParams) {
  return request<Response<RefreshResponse>>({
    url: '/auth/refresh',
    method: 'POST',
    data,
  })
}

/** 获取当前登录用户的教材配置；未配置时后端返回默认值（grade 可能为 null） */
export function getUserTextbookConfig() {
  return request<Response<UserTextbookConfig>>({
    url: '/user/textbook-config',
    method: 'GET',
  })
}

/** 保存当前登录用户的教材配置，存在则更新、不存在则新增 */
export function updateUserTextbookConfig(data: UpdateUserTextbookConfigParams) {
  return request<Response<UserTextbookConfig>>({
    url: '/user/textbook-config',
    method: 'PUT',
    data,
  })
}
