package com.liuzane.aiteachingassistant.model.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import lombok.Data;
import lombok.EqualsAndHashCode;

@Data
@EqualsAndHashCode(callSuper = true)
@TableName("user")
public class User extends CommonField {

  @TableId(type = IdType.AUTO)
  private Integer id;

  private String username;

  private String email;

  private String password;
}
