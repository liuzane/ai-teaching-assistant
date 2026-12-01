package com.liuzane.aiteachingassistant.model.vo;

import lombok.Data;

/**
 * 用户教材配置视图对象：仅返回前端需要的年级与教材版本字段，
 * 不暴露 userId、审计字段等内部信息。
 */
@Data
public class UserTextbookConfigVO {

  /** 年级：1-12，分别对应小学一年级到高三；未配置时为 null */
  private Integer grade;

  /** 语文教材版本，如统编版 */
  private String chineseTextbookVersion;

  /** 英语教材版本，如人教版 */
  private String englishTextbookVersion;
}
