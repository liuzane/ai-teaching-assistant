package com.liuzane.aiteachingassistant.model.dto.response;

import lombok.Data;

/**
 * Dify 文字转语音结果
 */
@Data
public class TextToAudioResponse {

  /**
   * 音频内容。
   */
  private byte[] audio;

  /**
   * 音频容器格式，如 audio/mpeg、audio/wav，由 Dify 供应商实际返回的类型决定。
   */
  private String contentType;
}
