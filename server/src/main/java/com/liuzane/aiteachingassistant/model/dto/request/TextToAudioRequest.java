package com.liuzane.aiteachingassistant.model.dto.request;

import lombok.Data;

/**
 * Dify 文字转语音请求体
 */
@Data
public class TextToAudioRequest {

  /**
   * 要合成为语音的文本。
   */
  private String text;

  /**
   * 音色，为空时使用应用配置的默认音色。
   */
  private String voice;
}
