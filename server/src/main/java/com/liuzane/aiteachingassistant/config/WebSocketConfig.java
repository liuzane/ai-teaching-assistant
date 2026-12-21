package com.liuzane.aiteachingassistant.config;

import com.liuzane.aiteachingassistant.websocket.AsrWebSocketHandler;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

import lombok.RequiredArgsConstructor;

@Configuration
@EnableWebSocket
@RequiredArgsConstructor
public class WebSocketConfig implements WebSocketConfigurer {

  private final AsrWebSocketHandler asrWebSocketHandler;

  @Override
  public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
    registry.addHandler(asrWebSocketHandler, "/audio/asr/ws")
        // 与 REST 接口一样由 JWT 鉴权，允许独立部署的前端跨域建立连接。
        .setAllowedOriginPatterns("*");
  }
}
