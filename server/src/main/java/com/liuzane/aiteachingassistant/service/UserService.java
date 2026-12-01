package com.liuzane.aiteachingassistant.service;

import org.springframework.stereotype.Service;
import com.liuzane.aiteachingassistant.common.Result;
import com.liuzane.aiteachingassistant.model.dto.request.UserTextbookConfigRequest;
import com.liuzane.aiteachingassistant.model.vo.UserTextbookConfigVO;
import com.liuzane.aiteachingassistant.model.vo.UserInfoVO;

@Service
public interface UserService {
  public Result<UserInfoVO> getUserInfo(String username);

  /**
   * 获取当前登录用户的教材配置；不存在时返回默认值（grade 为 null）。
   * @param userInfoStr JWT subject，格式为 "username:userId"
   */
  public Result<UserTextbookConfigVO> getUserTextbookConfig(String userInfoStr);

  /**
   * 保存当前登录用户的教材配置：存在则更新，不存在则新增。
   * @param userInfoStr JWT subject，格式为 "username:userId"
   * @param request 教材配置请求体
   */
  public Result<UserTextbookConfigVO> saveUserTextbookConfig(String userInfoStr, UserTextbookConfigRequest request);
}
