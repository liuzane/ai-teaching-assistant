package com.liuzane.aiteachingassistant.controller;

import java.io.IOException;
import java.io.UncheckedIOException;

import com.liuzane.aiteachingassistant.common.Result;
import com.liuzane.aiteachingassistant.enums.ResultCodeEnum;
import com.liuzane.aiteachingassistant.model.dto.request.TextToAudioRequest;
import com.liuzane.aiteachingassistant.model.dto.response.TextToAudioResponse;
import com.liuzane.aiteachingassistant.service.AudioService;
import com.liuzane.aiteachingassistant.utils.ToolsUtil;

import jakarta.servlet.ServletOutputStream;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import reactor.core.Exceptions;
import reactor.core.publisher.Mono;

/**
 * 音频服务：直接对接 kokoro-fastapi（文字转语音）与 funasr-api（语音转文字）。
 */
@Slf4j
@RestController
@RequiredArgsConstructor
@RequestMapping("/audio")
public class AudioController {

  private final AudioService audioService;

  /**
   * 文字转语音（对应 kokoro-fastapi POST /v1/audio/speech），流式返回音频二进制内容。
   * 直接写 HttpServletResponse 而不是用 StreamingResponseBody：后者会走容器的异步处理，
   * 一旦触发 async 超时或客户端断开，Spring 会 cancel(true) 正在阻塞写出的任务并 interrupt，
   * 表现为 .block() 抛 InterruptedException、请求以 500 结束。
   */
  @PostMapping("/tts")
  public void textToSpeech(
    @AuthenticationPrincipal String userInfoStr,
    @RequestBody TextToAudioRequest request,
    HttpServletResponse response) throws IOException {

    // 先拿到上游状态码与 Content-Type：成功后才提交响应头，失败时仍可返回标准 JSON 错误
    TextToAudioResponse data = audioService
        .textToSpeech(request.getText(), request.getVoice(), ToolsUtil.extractUserId(userInfoStr))
        .block();
    if (data == null) {
      throw new IllegalStateException("文字转语音失败：上游未返回音频");
    }

    response.setContentType(data.getContentType());
    ServletOutputStream outputStream = response.getOutputStream();
    try {
      // 同步边收边写：每收到一段音频立即 flush，浏览器仍可增量接收
      data.getAudio()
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
    } catch (RuntimeException e) {
      if (Exceptions.unwrap(e) instanceof IOException) {
        // 客户端提前断开（切页、重新点击播放、刷新）：音频已无接收方，属正常情况
        log.debug("音频流写出中断，客户端可能已断开: {}", e.getMessage());
        return;
      }
      throw e;
    }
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
