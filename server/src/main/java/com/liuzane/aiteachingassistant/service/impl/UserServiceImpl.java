package com.liuzane.aiteachingassistant.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.liuzane.aiteachingassistant.common.Result;
import com.liuzane.aiteachingassistant.mapper.UserTextbookConfigMapper;
import com.liuzane.aiteachingassistant.mapper.UserMapper;
import com.liuzane.aiteachingassistant.model.entity.UserTextbookConfig;
import com.liuzane.aiteachingassistant.model.entity.User;
import com.liuzane.aiteachingassistant.model.dto.request.UserTextbookConfigRequest;
import com.liuzane.aiteachingassistant.model.vo.UserTextbookConfigVO;
import com.liuzane.aiteachingassistant.model.vo.UserInfoVO;
import com.liuzane.aiteachingassistant.service.UserService;
import com.liuzane.aiteachingassistant.utils.CommonFieldUtils;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class UserServiceImpl implements UserService {
  @Autowired
  private final UserMapper userMapper;

  @Autowired
  private final UserTextbookConfigMapper userTextbookConfigMapper;

  /** 语文教材版本默认值 */
  private static final String DEFAULT_CHINESE_VERSION = "统编版";
  /** 英语教材版本默认值 */
  private static final String DEFAULT_ENGLISH_VERSION = "人教版";

  @Override
  public Result<UserInfoVO> getUserInfo(String username) {
    User user = userMapper.selectOne(
      new LambdaQueryWrapper<User>().eq(User::getUsername, username)
    );
    if (user == null) {
      return Result.fail(HttpStatus.BAD_REQUEST.value(), "用户不存在");
    }
    UserInfoVO vo = new UserInfoVO();
    vo.setId(user.getId().toString());
    vo.setUsername(username);
    vo.setEmail(user.getEmail());
    vo.setRole("");
    return Result.success(vo);
  }

  @Override
  public Result<UserTextbookConfigVO> getUserTextbookConfig(String userInfoStr) {
    Integer userId = extractUserId(userInfoStr);
    if (userId == null) {
      return Result.fail(HttpStatus.BAD_REQUEST.value(), "用户信息异常");
    }

    UserTextbookConfig config = userTextbookConfigMapper.selectOne(
      new LambdaQueryWrapper<UserTextbookConfig>()
        .eq(UserTextbookConfig::getUserId, userId)
    );

    UserTextbookConfigVO vo = new UserTextbookConfigVO();
    if (config == null) {
      // 尚未配置时返回默认值，grade 为 null 表示未选择
      vo.setGrade(null);
      vo.setChineseTextbookVersion(DEFAULT_CHINESE_VERSION);
      vo.setEnglishTextbookVersion(DEFAULT_ENGLISH_VERSION);
      return Result.success(vo);
    }

    vo.setGrade(config.getGrade());
    vo.setChineseTextbookVersion(config.getChineseTextbookVersion());
    vo.setEnglishTextbookVersion(config.getEnglishTextbookVersion());
    return Result.success(vo);
  }

  @Override
  public Result<UserTextbookConfigVO> saveUserTextbookConfig(String userInfoStr, UserTextbookConfigRequest request) {
    Integer userId = extractUserId(userInfoStr);
    if (userId == null) {
      return Result.fail(HttpStatus.BAD_REQUEST.value(), "用户信息异常");
    }
    if (request == null) {
      return Result.fail(HttpStatus.BAD_REQUEST.value(), "请求参数不能为空");
    }

    Integer grade = request.getGrade();
    if (grade == null || grade < 1 || grade > 12) {
      return Result.fail(HttpStatus.BAD_REQUEST.value(), "年级参数不合法，需为 1-12");
    }
    // 语文教材版本由后端写死为统编版，不再从前端接收
    String englishVersion = isBlank(request.getEnglishTextbookVersion())
      ? DEFAULT_ENGLISH_VERSION : request.getEnglishTextbookVersion();

    UserTextbookConfig config = userTextbookConfigMapper.selectOne(
      new LambdaQueryWrapper<UserTextbookConfig>()
        .eq(UserTextbookConfig::getUserId, userId)
    );

    if (config == null) {
      config = new UserTextbookConfig();
      config.setUserId(userId);
      config.setGrade(grade);
      config.setChineseTextbookVersion(DEFAULT_CHINESE_VERSION);
      config.setEnglishTextbookVersion(englishVersion);
      CommonFieldUtils.add(config);
      userTextbookConfigMapper.insert(config);
    } else {
      config.setGrade(grade);
      config.setChineseTextbookVersion(DEFAULT_CHINESE_VERSION);
      config.setEnglishTextbookVersion(englishVersion);
      CommonFieldUtils.update(config);
      userTextbookConfigMapper.updateById(config);
    }

    UserTextbookConfigVO vo = new UserTextbookConfigVO();
    vo.setGrade(config.getGrade());
    vo.setChineseTextbookVersion(config.getChineseTextbookVersion());
    vo.setEnglishTextbookVersion(config.getEnglishTextbookVersion());
    return Result.success(vo);
  }

  /**
   * 从 JWT subject（格式为 "username:userId"）中解析出 userId。
   */
  private Integer extractUserId(String userInfoStr) {
    if (userInfoStr == null) {
      return null;
    }
    int separatorIndex = userInfoStr.lastIndexOf(':');
    if (separatorIndex < 0 || separatorIndex == userInfoStr.length() - 1) {
      return null;
    }
    String userIdStr = userInfoStr.substring(separatorIndex + 1).trim();
    try {
      return Integer.valueOf(userIdStr);
    } catch (NumberFormatException e) {
      return null;
    }
  }

  private boolean isBlank(String value) {
    return value == null || value.trim().isEmpty();
  }
}
