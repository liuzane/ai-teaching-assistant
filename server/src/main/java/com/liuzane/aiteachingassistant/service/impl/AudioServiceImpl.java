package com.liuzane.aiteachingassistant.service.impl;

import java.util.HashMap;
import java.util.Map;

import com.liuzane.aiteachingassistant.model.dto.response.TextToAudioResponse;
import com.liuzane.aiteachingassistant.service.AudioService;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DataBufferUtils;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;

import lombok.extern.slf4j.Slf4j;
import reactor.core.publisher.Mono;

/**
 * 音频服务实现：直接对接 kokoro-fastapi（TTS），不再经过 Dify。
 */
@Slf4j
@Service
public class AudioServiceImpl implements AudioService {

  /** 音频体积可能较大，放宽 WebClient 的内存缓冲上限 */
  private static final int MAX_IN_MEMORY_SIZE = 512 * 1024 * 1024;

  @Value("${audio.tts.base-url}")
  private String ttsBaseUrl;

  @Value("${audio.tts.model:kokoro}")
  private String ttsModel;

  @Value("${audio.tts.default-voice:zf_xiaoyi}")
  private String defaultVoice;

  @Value("${audio.tts.response-format:mp3}")
  private String ttsResponseFormat;

  private final WebClient webClient = WebClient.builder()
      .codecs(configurer -> configurer.defaultCodecs().maxInMemorySize(MAX_IN_MEMORY_SIZE))
      .build();

  @Override
  public Mono<TextToAudioResponse> textToSpeech(String text, String voice, String userId) {
    if (text == null || text.isBlank()) {
      return Mono.error(new RuntimeException("合成文本不能为空"));
    }

    Map<String, Object> body = new HashMap<>();
    body.put("model", ttsModel);
    body.put("input", text);
    // voice 为必填字段，前端未传时回退到配置的默认音色
    body.put("voice", (voice == null || voice.isBlank()) ? defaultVoice : voice);
    body.put("response_format", ttsResponseFormat);
    // 流式读取上游音频，避免等待完整音频生成后再返回
    body.put("stream", true);

    return webClient.post()
        .uri(ttsBaseUrl + "/audio/speech")
        .contentType(MediaType.APPLICATION_JSON)
        .bodyValue(body)
        .retrieve()
        .onStatus(status -> !status.is2xxSuccessful(), response -> response.bodyToMono(String.class)
            .defaultIfEmpty("")
            .flatMap(errBody -> {
              String snippet = errBody.length() > 200 ? errBody.substring(0, 200) + "..." : errBody;
              String msg = String.format("文字转语音失败: HTTP %d, 响应片段=%s",
                  response.statusCode().value(), snippet);
              log.error(msg);
              return Mono.error(new RuntimeException(msg));
            }))
        // 必须用 toEntityFlux：它会等到返回的 Flux 被消费/终止后才释放上游响应体。
        // 若用 exchangeToMono + Mono.just(持有一个未订阅的 Flux)，Mono 完成时会立即
        // releaseBody() 把音频流排空，调用方随后订阅只能拿到空流或直接挂住。
        .toEntityFlux(DataBuffer.class)
        .map(entity -> {
          MediaType contentType = entity.getHeaders().getContentType();
          TextToAudioResponse audioResponse = new TextToAudioResponse();
          audioResponse.setAudio(entity.getBody().map(buffer -> {
            byte[] bytes = new byte[buffer.readableByteCount()];
            buffer.read(bytes);
            DataBufferUtils.release(buffer);
            return bytes;
          }));
          audioResponse.setContentType(
              (contentType != null ? contentType : MediaType.parseMediaType("audio/mpeg")).toString());
          return audioResponse;
        });
  }

}
