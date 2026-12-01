package com.liuzane.aiteachingassistant.model.dto.request;

import lombok.Data;

/**
 * 保存用户教材配置请求体：年级（1-12）、英语教材版本；语文教材版本由后端写死，无需前端传入。
 */
@Data
public class UserTextbookConfigRequest {

  /** 年级：1-12，分别对应小学一年级到高三 */
  private Integer grade;

  /** 英语教材版本，如人教版、外研版 */
  private String englishTextbookVersion;
}
