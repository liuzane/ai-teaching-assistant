package com.liuzane.aiteachingassistant.model.dto.response;

import lombok.Data;
import reactor.core.publisher.Flux;

/**
 * 文字转语音结果
 */
@Data
public class TextToAudioResponse {

  /**
   * 音频内容流。
   */
  private Flux<byte[]> audio;

  /**
   * 音频容器格式，如 audio/mpeg、audio/wav，由 TTS 服务实际返回的类型决定。
   */
  private String contentType;
}
