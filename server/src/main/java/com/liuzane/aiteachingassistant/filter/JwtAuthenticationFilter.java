package com.liuzane.aiteachingassistant.filter;

import com.liuzane.aiteachingassistant.enums.ResultCodeEnum;
import com.liuzane.aiteachingassistant.utils.JwtUtil;
import com.liuzane.aiteachingassistant.common.Result;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import tools.jackson.databind.ObjectMapper;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.util.List;

@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {
  @Autowired
  private JwtUtil jwtUtil;

  @Autowired
  private ObjectMapper objectMapper;

  private static final String ASR_WEBSOCKET_PATH = "/audio/asr/ws";

  private static final List<String> WHITE_LIST = List.of(
    "/auth/login",
    "/auth/refresh"
  );

  @Override
  protected boolean shouldNotFilter(HttpServletRequest request) {
    String path = request.getServletPath();
    return WHITE_LIST.stream().anyMatch(path::startsWith);
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
    String accessToken = resolveAccessToken(request);

    if (accessToken == null) {
      writeError(response, ResultCodeEnum.UN_AUTH);
      return;
    }

    if (!jwtUtil.validateToken(accessToken)) {
      writeError(response, ResultCodeEnum.UN_AUTH);
      return;
    }

    String userInfoStr = jwtUtil.extractUserInfoStr(accessToken);
    if (userInfoStr != null && SecurityContextHolder.getContext().getAuthentication() == null) {
      UsernamePasswordAuthenticationToken authentication = new UsernamePasswordAuthenticationToken(
        userInfoStr,
        null,
        AuthorityUtils.NO_AUTHORITIES
      );
      SecurityContextHolder.getContext().setAuthentication(authentication);
    }
    chain.doFilter(request, response);
  }

  /**
   * 普通请求从 Authorization 请求头取 Token；浏览器 WebSocket 无法自定义该请求头，
   * 因此仅实时 ASR 握手允许使用 token 查询参数。
   */
  private String resolveAccessToken(HttpServletRequest request) {
    String authHeader = request.getHeader("Authorization");
    if (authHeader != null && authHeader.startsWith("Bearer ")) {
      return authHeader.substring(7);
    }
    if (ASR_WEBSOCKET_PATH.equals(request.getServletPath())) {
      String token = request.getParameter("token");
      return token == null || token.isBlank() ? null : token;
    }
    return null;
  }

  private void writeError(HttpServletResponse response, ResultCodeEnum codeEnum) throws IOException {
    response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);          // HTTP 状态码
    response.setContentType("application/json;charset=UTF-8");
    response.setCharacterEncoding("UTF-8");

    Result<Void> result = Result.fail(codeEnum.getCode(), codeEnum.getMsg());
    response.getWriter().write(objectMapper.writeValueAsString(result));
  }
}
