package com.liuzane.aiteachingassistant.controller;

import java.io.IOException;
import java.io.UncheckedIOException;

import com.liuzane.aiteachingassistant.common.Result;
import com.liuzane.aiteachingassistant.enums.ResultCodeEnum;
import com.liuzane.aiteachingassistant.model.dto.request.TextToAudioRequest;
import com.liuzane.aiteachingassistant.service.AudioService;
import com.liuzane.aiteachingassistant.utils.ToolsUtil;

import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import lombok.RequiredArgsConstructor;
import reactor.core.publisher.Mono;

/**
 * 音频服务：直接对接 kokoro-fastapi（文字转语音）与 funasr-api（语音转文字）。
 */
@RestController
@RequiredArgsConstructor
@RequestMapping("/audio")
public class AudioController {

  private final AudioService audioService;

  /**
   * 文字转语音（对应 kokoro-fastapi POST /v1/audio/speech），流式返回音频二进制内容
   */
  @PostMapping("/tts")
  public Mono<ResponseEntity<StreamingResponseBody>> textToSpeech(
    @AuthenticationPrincipal String userInfoStr,
    @RequestBody TextToAudioRequest request) {
    return audioService.textToSpeech(request.getText(), request.getVoice(), ToolsUtil.extractUserId(userInfoStr))
        .map(data -> {
          StreamingResponseBody body = outputStream -> data.getAudio()
              .doOnNext(bytes -> {
                try {
                  outputStream.write(bytes);
                  outputStream.flush();
                } catch (IOException e) {
                  throw new UncheckedIOException("写出音频流失败", e);
                }
              })
              .then()
              .block();
          return ResponseEntity.ok()
              .contentType(MediaType.parseMediaType(data.getContentType()))
              .body(body);
        });
  }

  /**
   * 语音转文字（对应 funasr-api POST /v1/audio/transcriptions）
   */
  @PostMapping(value = "/asr", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  public Mono<Result<String>> automaticSpeechRecognition(
    @AuthenticationPrincipal String userInfoStr,
    @RequestParam("file") MultipartFile file) {
    return audioService.automaticSpeechRecognition(file, ToolsUtil.extractUserId(userInfoStr))
        .map(Result::<String>success)
        .onErrorResume(e -> Mono.just(Result.fail(ResultCodeEnum.FAILURE.getCode(), e.getMessage())));
  }
}
