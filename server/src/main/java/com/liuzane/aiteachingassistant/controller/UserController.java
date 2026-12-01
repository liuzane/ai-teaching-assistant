package com.liuzane.aiteachingassistant.controller;

import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.security.core.annotation.AuthenticationPrincipal;

import com.liuzane.aiteachingassistant.common.Result;
import com.liuzane.aiteachingassistant.service.UserService;
import com.liuzane.aiteachingassistant.model.dto.request.UserTextbookConfigRequest;
import com.liuzane.aiteachingassistant.model.vo.UserTextbookConfigVO;
import com.liuzane.aiteachingassistant.model.vo.UserInfoVO;

import lombok.RequiredArgsConstructor;

@RestController
@RequiredArgsConstructor
@RequestMapping("/user")
public class UserController {

  private final UserService service;

  /**
   * 获取当前登录用户信息
   */
  @GetMapping("/info")
  public Result<UserInfoVO> getUserInfo(@AuthenticationPrincipal String userInfoStr) {
    return service.getUserInfo(extractUsername(userInfoStr));
  }

  /**
   * 获取当前登录用户的教材配置（年级、语文/英语教材版本）
   */
  @GetMapping("/textbook-config")
  public Result<UserTextbookConfigVO> getUserTextbookConfig(@AuthenticationPrincipal String userInfoStr) {
    return service.getUserTextbookConfig(userInfoStr);
  }

  /**
   * 保存当前登录用户的教材配置：存在则更新，不存在则新增
   */
  @PutMapping("/textbook-config")
  public Result<UserTextbookConfigVO> saveUserTextbookConfig(
    @AuthenticationPrincipal String userInfoStr,
    @RequestBody UserTextbookConfigRequest request
  ) {
    return service.saveUserTextbookConfig(userInfoStr, request);
  }

  /**
   * 从 JWT subject（格式为 "username:userId"）中解析出 username
   */
  private String extractUsername(String userInfoStr) {
    int separatorIndex = userInfoStr == null ? -1 : userInfoStr.lastIndexOf(':');
    return separatorIndex < 0 ? userInfoStr : userInfoStr.substring(0, separatorIndex);
  }
}
