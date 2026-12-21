package com.liuzane.aiteachingassistant.service;

import com.liuzane.aiteachingassistant.model.dto.response.TextToAudioResponse;

import reactor.core.publisher.Mono;

public interface AudioService {

  /**
   * 文字转语音（对应 kokoro-fastapi POST /v1/audio/speech）
   *
   * @param text   要合成为语音的文本
   * @param voice  音色，为空时使用配置的默认音色
   * @param userId 终端用户标识（kokoro-fastapi 本身不区分用户，仅预留用于日志/扩展）
   * @return 音频内容流及其 Content-Type
   */
  Mono<TextToAudioResponse> textToSpeech(String text, String voice, String userId);

}
