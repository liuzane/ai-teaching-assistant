package com.liuzane.aiteachingassistant.service.impl;

import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Function;

import com.liuzane.aiteachingassistant.model.dto.response.TextToAudioResponse;
import com.liuzane.aiteachingassistant.service.AudioService;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DataBufferUtils;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.client.MultipartBodyBuilder;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.reactive.function.BodyInserters;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.WebClient;

import lombok.extern.slf4j.Slf4j;
import reactor.core.publisher.Mono;
import tools.jackson.databind.ObjectMapper;

/**
 * 音频服务实现：直接对接 kokoro-fastapi（TTS）与 funasr-api（ASR），不再经过 Dify。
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

  @Value("${audio.asr.base-url}")
  private String asrBaseUrl;

  @Value("${audio.asr.model:sensevoice}")
  private String asrModel;

  private final WebClient webClient = WebClient.builder()
      .codecs(configurer -> configurer.defaultCodecs().maxInMemorySize(MAX_IN_MEMORY_SIZE))
      .build();

  private final ObjectMapper objectMapper = new ObjectMapper();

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

  @Override
  public Mono<String> automaticSpeechRecognition(MultipartFile file, String userId) {
    if (file == null || file.isEmpty()) {
      return Mono.error(new RuntimeException("请上传音频文件"));
    }

    byte[] content;
    try {
      content = file.getBytes();
    } catch (IOException e) {
      return Mono.error(new RuntimeException("读取上传音频失败: " + e.getMessage(), e));
    }

    MultipartBodyBuilder builder = new MultipartBodyBuilder();
    builder.part("file", toResource(content, file.getOriginalFilename()))
        .contentType(resolveContentType(file.getContentType()));
    builder.part("model", asrModel);
    // 显式声明返回 JSON，便于从响应中取 text 字段
    builder.part("response_format", "json");

    return webClient.post()
        .uri(asrBaseUrl + "/audio/transcriptions")
        .contentType(MediaType.MULTIPART_FORM_DATA)
        .body(BodyInserters.fromMultipartData(builder.build()))
        .exchangeToMono(response -> handleResponse(response,
            respBody -> objectMapper.readTree(respBody).path("text").asString(), "语音转文字"));
  }

  /**
   * 将上传的字节包装为带文件名的 Resource，供 multipart 请求使用
   *
   * @param content  音频内容
   * @param filename 原始文件名
   * @return 带文件名的 Resource
   */
  private Resource toResource(byte[] content, String filename) {
    String name = filename == null || filename.isBlank() ? "audio" : filename;
    return new ByteArrayResource(content) {
      @Override
      public String getFilename() {
        return name;
      }
    };
  }

  /**
   * 解析上传文件的 MIME 类型，缺失或非法时回退为 application/octet-stream
   *
   * @param contentType 上传文件声明的类型
   * @return 合法的 MediaType
   */
  private MediaType resolveContentType(String contentType) {
    if (contentType == null || contentType.isBlank()) {
      return MediaType.APPLICATION_OCTET_STREAM;
    }
    try {
      return MediaType.parseMediaType(contentType);
    } catch (Exception e) {
      return MediaType.APPLICATION_OCTET_STREAM;
    }
  }

  /**
   * 统一处理 WebClient 响应：非 2xx 抛出带响应片段的异常；2xx 时调用解析函数。
   *
   * @param response  WebClient 响应
   * @param parser    JSON 解析函数
   * @param operation 操作描述（用于日志）
   * @return 解析结果
   */
  private <T> Mono<T> handleResponse(ClientResponse response, Function<String, T> parser, String operation) {
    HttpStatusCode status = response.statusCode();
    return response.bodyToMono(String.class)
        .flatMap(body -> {
          if (!status.is2xxSuccessful()) {
            String snippet = body.length() > 200 ? body.substring(0, 200) + "..." : body;
            String msg = String.format("%s 失败: HTTP %d, 响应片段=%s", operation, status.value(), snippet);
            log.error(msg);
            return Mono.error(new RuntimeException(msg));
          }
          try {
            return Mono.just(parser.apply(body));
          } catch (Exception e) {
            String snippet = body.length() > 200 ? body.substring(0, 200) + "..." : body;
            String msg = String.format("%s 响应解析失败: %s, HTTP %d, 响应片段=%s", operation, e.getMessage(),
                status.value(), snippet);
            log.error(msg, e);
            return Mono.error(new RuntimeException(msg, e));
          }
        });
  }
}
