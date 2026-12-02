package com.liuzane.aiteachingassistant.service;

import com.liuzane.aiteachingassistant.model.dto.response.TextToAudioResponse;

import org.springframework.web.multipart.MultipartFile;

import reactor.core.publisher.Mono;

public interface DifyAudioService {

  /**
   * 文字转语音（对应 Dify POST /text-to-audio）
   *
   * @param text   要合成为语音的文本
   * @param voice  音色，为空时使用应用配置的默认音色
   * @param userId 终端用户标识
   * @return 音频内容及其 Content-Type
   */
  Mono<TextToAudioResponse> textToAudio(String text, String voice, String userId);

  /**
   * 语音转文字（对应 Dify POST /audio-to-text）
   *
   * @param file   上传的音频文件
   * @param userId 终端用户标识
   * @return 转写后的文字
   */
  Mono<String> audioToText(MultipartFile file, String userId);
}
