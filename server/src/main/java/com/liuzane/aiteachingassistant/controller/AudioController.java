package com.liuzane.aiteachingassistant.controller;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Duration;
import java.util.concurrent.TimeoutException;

import com.liuzane.aiteachingassistant.common.Result;
import com.liuzane.aiteachingassistant.enums.ResultCodeEnum;
import com.liuzane.aiteachingassistant.model.dto.request.TextToAudioRequest;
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
import org.springframework.web.context.request.async.DeferredResult;
import org.springframework.web.multipart.MultipartFile;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import reactor.core.Disposable;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

/**
 * 音频服务：直接对接 kokoro-fastapi（文字转语音）与 funasr-api（语音转文字）。
 */
@Slf4j
@RestController
@RequiredArgsConstructor
@RequestMapping("/audio")
public class AudioController {

  private final AudioService audioService;

  /** 该流式接口的异步超时与上游合成超时上限：1 小时 */
  private static final Duration TTS_ASYNC_TIMEOUT = Duration.ofHours(1);

  /**
   * 文字转语音（对应 kokoro-fastapi POST /v1/audio/speech），流式返回音频二进制内容。
   * 返回 {@code DeferredResult} 由 Spring 异步处理，不再阻塞请求线程：
   * 上游 WebClient 边合成边推送音频分片，收到后立即写出并 flush，浏览器可增量接收。
   * 该接口为长耗时流式接口，单独通过 DeferredResult 构造参数将异步超时设为 1 小时，
   * 避免容器默认超时中断音频流；超时或请求结束时会主动取消上游合成，释放资源。
   */
  @PostMapping("/tts")
  public DeferredResult<Void> textToSpeech(
    @AuthenticationPrincipal String userInfoStr,
    @RequestBody TextToAudioRequest request,
    HttpServletResponse response) {

    // 单独为该接口设置 1 小时异步超时（默认通常为 30s），避免长音频被容器中断
    DeferredResult<Void> deferred = new DeferredResult<>(TTS_ASYNC_TIMEOUT.toMillis());

    // 先拿到上游响应：成功后才提交响应头，失败时走 handleStreamError 交由全局异常处理器
    Disposable disposable = audioService
        .textToSpeech(request.getText(), request.getVoice(), ToolsUtil.extractUserId(userInfoStr))
        .flatMap(data -> {
          response.setContentType(data.getContentType());
          // 写出是阻塞 IO，切到 boundedElastic 线程池，避免占用 WebClient 的事件循环线程
          return data.getAudio()
              .publishOn(Schedulers.boundedElastic())
              .doOnNext(bytes -> writeAndFlush(response, bytes))
              .then();
        })
        .subscribe(
            unused -> deferred.setResult(null),
            error -> handleStreamError(deferred, response, error));

    // 到达 1 小时上限：先结束请求再取消上游合成。响应头通常已提交，无法也无需再写错误
    deferred.onTimeout(() -> {
      log.debug("TTS 流式响应超时（{}），取消上游合成", TTS_ASYNC_TIMEOUT);
      deferred.setResult(null);
      disposable.dispose();
    });
    // 请求结束（正常完成/超时/客户端断开）时确保取消上游订阅，释放资源
    deferred.onCompletion(disposable::dispose);

    return deferred;
  }

  /** 单段音频写出并立即 flush，让浏览器尽早收到数据 */
  private void writeAndFlush(HttpServletResponse response, byte[] bytes) {
    try {
      ServletOutputStream outputStream = response.getOutputStream();
      outputStream.write(bytes);
      outputStream.flush();
    } catch (IOException e) {
      throw new UncheckedIOException("写出音频流失败", e);
    }
  }

  /**
   * 处理流式写出阶段的异常：客户端断开/超时或响应已提交时静默结束；
   * 否则（响应未提交的上游失败）交给全局异常处理器返回标准 JSON 错误。
   */
  private void handleStreamError(DeferredResult<Void> deferred, HttpServletResponse response, Throwable error) {
    if (deferred.isSetOrExpired()) {
      return;
    }
    if (isStreamAbortError(error) || response.isCommitted()) {
      log.debug("音频流结束: {}", error.getMessage());
      deferred.setResult(null);
      return;
    }
    deferred.setErrorResult(error);
  }

  /** 判断是否为“可静默结束”的流式中止异常：客户端断开(IOException)或超时(TimeoutException) */
  private static boolean isStreamAbortError(Throwable e) {
    for (Throwable t = e; t != null; t = t.getCause()) {
      if (t instanceof TimeoutException || t instanceof IOException) {
        return true;
      }
      if (t instanceof UncheckedIOException && t.getCause() instanceof IOException) {
        return true;
      }
    }
    return false;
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
