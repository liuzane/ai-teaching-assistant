package com.liuzane.aiteachingassistant.utils;

import com.liuzane.aiteachingassistant.model.entity.CommonField;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.LocalDateTime;

public final class CommonFieldUtils {

  private CommonFieldUtils() {
  }

  /** 新增数据时设置创建人、更新人、创建时间和更新时间。 */
  public static void add(CommonField entity) {
    String currentUsername = getCurrentUsername();
    LocalDateTime now = LocalDateTime.now();
    entity.setCreateBy(currentUsername);
    entity.setUpdateBy(currentUsername);
    entity.setCreateTime(now);
    entity.setUpdateTime(now);
  }

  /** 更新数据时设置更新人和更新时间。 */
  public static void update(CommonField entity) {
    entity.setUpdateBy(getCurrentUsername());
    entity.setUpdateTime(LocalDateTime.now());
  }

  private static String getCurrentUsername() {
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    if (authentication == null) {
      return null;
    }
    String userInfo = authentication.getName();
    int separatorIndex = userInfo.lastIndexOf(':');
    return separatorIndex < 0 ? userInfo : userInfo.substring(0, separatorIndex);
  }
}
