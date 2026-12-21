package com.liuzane.aiteachingassistant.websocket;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.AbstractWebSocketHandler;

import lombok.extern.slf4j.Slf4j;

/**
 * 实时语音识别代理：在浏览器与 funasr-api 之间透明转发文本控制帧和二进制音频帧。
 */
@Slf4j
@Component
public class AsrWebSocketHandler extends AbstractWebSocketHandler {

  private static final String UPSTREAM_ATTRIBUTE = AsrWebSocketHandler.class.getName() + ".upstream";
  private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(10);

  private final HttpClient httpClient = HttpClient.newHttpClient();
  private final URI upstreamUri;

  public AsrWebSocketHandler(@Value("${audio.asr.base-url}") String asrBaseUrl) {
    this.upstreamUri = URI.create(asrBaseUrl);
  }

  @Override
  public void afterConnectionEstablished(WebSocketSession session) {
    CompletableFuture<WebSocket> connecting = httpClient.newWebSocketBuilder()
        .connectTimeout(CONNECT_TIMEOUT)
        .subprotocols("binary")
        .buildAsync(upstreamUri, new UpstreamListener(session));
    try {
      WebSocket upstream = connecting.get(CONNECT_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);
      session.getAttributes().put(UPSTREAM_ATTRIBUTE, upstream);
      log.debug("实时 ASR 已连接上游: sessionId={}, upstream={}", session.getId(), upstreamUri);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      connecting.cancel(true);
      closeClient(session, CloseStatus.SERVER_ERROR.withReason("ASR 上游连接被中断"));
    } catch (ExecutionException | TimeoutException | RuntimeException e) {
      connecting.cancel(true);
      log.error("连接 funasr-api WebSocket 失败: {}", upstreamUri, e);
      closeClient(session, CloseStatus.SERVER_ERROR.withReason("ASR 上游连接失败"));
    }
  }

  @Override
  protected void handleTextMessage(WebSocketSession session, TextMessage message) {
    WebSocket upstream = getUpstream(session);
    if (upstream == null) {
      return;
    }
    upstream.sendText(message.getPayload(), message.isLast())
        .whenComplete((ignored, error) -> {
          if (error != null) {
            handleUpstreamFailure(session, error);
          }
        });
  }

  @Override
  protected void handleBinaryMessage(WebSocketSession session, BinaryMessage message) {
    WebSocket upstream = getUpstream(session);
    if (upstream == null) {
      return;
    }
    // 异步发送完成前上游仍可能读取该缓冲区，因此复制一份，避免容器复用原缓冲区。
    ByteBuffer source = message.getPayload().duplicate();
    byte[] bytes = new byte[source.remaining()];
    source.get(bytes);
    upstream.sendBinary(ByteBuffer.wrap(bytes), message.isLast())
        .whenComplete((ignored, error) -> {
          if (error != null) {
            handleUpstreamFailure(session, error);
          }
        });
  }

  @Override
  public void handleTransportError(WebSocketSession session, Throwable exception) {
    log.warn("实时 ASR 客户端连接异常: sessionId={}, error={}", session.getId(), exception.getMessage());
    closeUpstream(session, true);
    closeClient(session, CloseStatus.SERVER_ERROR);
  }

  @Override
  public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
    closeUpstream(session, false);
    log.debug("实时 ASR 连接关闭: sessionId={}, status={}", session.getId(), status);
  }

  private WebSocket getUpstream(WebSocketSession session) {
    return (WebSocket) session.getAttributes().get(UPSTREAM_ATTRIBUTE);
  }

  private void handleUpstreamFailure(WebSocketSession session, Throwable error) {
    log.warn("funasr-api WebSocket 转发失败: sessionId={}, error={}", session.getId(), error.getMessage());
    closeUpstream(session, true);
    closeClient(session, CloseStatus.SERVER_ERROR.withReason("ASR 上游转发失败"));
  }

  private void closeUpstream(WebSocketSession session, boolean abort) {
    Object value = session.getAttributes().remove(UPSTREAM_ATTRIBUTE);
    if (!(value instanceof WebSocket)) {
      return;
    }
    WebSocket upstream = (WebSocket) value;
    if (upstream.isOutputClosed()) {
      return;
    }
    if (abort) {
      upstream.abort();
    } else {
      upstream.sendClose(WebSocket.NORMAL_CLOSURE, "client closed");
    }
  }

  private static void sendToClient(WebSocketSession session, WebSocketMessage<?> message) throws IOException {
    // Tomcat 的 WebSocketSession 不允许多个上游线程并发写出。
    synchronized (session) {
      if (session.isOpen()) {
        session.sendMessage(message);
      }
    }
  }

  private static void closeClient(WebSocketSession session, CloseStatus status) {
    synchronized (session) {
      if (!session.isOpen()) {
        return;
      }
      try {
        session.close(status);
      } catch (IOException e) {
        log.debug("关闭实时 ASR 客户端连接失败: sessionId={}", session.getId(), e);
      }
    }
  }

  /** 接收 funasr-api 的识别结果，并转发给对应的浏览器会话。 */
  private static final class UpstreamListener implements WebSocket.Listener {

    private final WebSocketSession clientSession;

    private UpstreamListener(WebSocketSession clientSession) {
      this.clientSession = clientSession;
    }

    @Override
    public void onOpen(WebSocket webSocket) {
      webSocket.request(1);
    }

    @Override
    public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
      forward(webSocket, new TextMessage(data, last));
      return null;
    }

    @Override
    public CompletionStage<?> onBinary(WebSocket webSocket, ByteBuffer data, boolean last) {
      forward(webSocket, new BinaryMessage(data, last));
      return null;
    }

    @Override
    public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
      closeClient(clientSession, new CloseStatus(statusCode, reason));
      return null;
    }

    @Override
    public void onError(WebSocket webSocket, Throwable error) {
      log.warn("funasr-api WebSocket 异常: sessionId={}, error={}", clientSession.getId(), error.getMessage());
      webSocket.abort();
      closeClient(clientSession, CloseStatus.SERVER_ERROR.withReason("ASR 上游连接异常"));
    }

    private void forward(WebSocket webSocket, WebSocketMessage<?> message) {
      try {
        sendToClient(clientSession, message);
      } catch (IOException | RuntimeException e) {
        log.warn("转发 ASR 识别结果失败: sessionId={}, error={}", clientSession.getId(), e.getMessage());
        webSocket.abort();
        closeClient(clientSession, CloseStatus.SERVER_ERROR.withReason("ASR 结果转发失败"));
      } finally {
        webSocket.request(1);
      }
    }
  }
}
