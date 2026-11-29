package com.liuzane.aiteachingassistant.model.entity;

import com.baomidou.mybatisplus.annotation.TableField;

import lombok.Data;

import java.time.LocalDateTime;

@Data
public class CommonField {

  /** 创建人 */
  @TableField("create_by")
  private String createBy;

  /** 更新人 */
  @TableField("update_by")
  private String updateBy;

  /** 创建时间 */
  @TableField("create_time")
  private LocalDateTime createTime;

  /** 更新时间 */
  @TableField("update_time")
  private LocalDateTime updateTime;
}
