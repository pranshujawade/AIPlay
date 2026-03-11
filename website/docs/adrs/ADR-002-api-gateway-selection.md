---
sidebar_position: 2
title: "ADR-002: API Gateway Selection"
---

# ADR-002: API Gateway Selection

| Field | Value |
|-------|-------|
| **Status** | Accepted |
| **Date** | 2026-03-11 |
| **Author** | Platform Architecture Team |
| **Deciders** | CTO, VP Engineering, Platform Lead |
| **Consulted** | Backend Team, DevOps Team |
| **Informed** | All Engineering Staff, Security Team |

---

## Context

Sawt AI requires a robust API gateway to handle public-facing API traffic for our Arabic-first Voice AI platform. The gateway must support our core use cases: Text-to-Speech (TTS), Speech-to-Text (STT), voice cloning, sound effects, music generation, and voice isolation. Our platform serves ~1,000 concurrent users today, scaling to 10,000+ in the near term.

### Critical Requirements

| Requirement | Priority | Description |
|-------------|----------|-------------|
| **WebSocket Support** | Critical | Streaming TTS and real-time STT require persistent WebSocket connections |
| **Authentication** | Critical | API key validation, JWT verification, OAuth2 integration |
| **Rate Limiting** | Critical | Tiered limits (free, pro, enterprise), per-user and per-endpoint granularity |
| **Request Validation** | High | JSON Schema validation, payload size limits, content-type enforcement |
| **CORS Handling** | High | Browser-based SDK support requires flexible CORS configuration |
| **API Versioning** | High | Support for v1, v2, and future versions with graceful deprecation |
| **Observability** | High | Request/response logging, metrics, distributed tracing |
| **gRPC Support** | Medium | Internal service communication efficiency |
| **Custom Plugins** | Medium | Arabic-specific request processing, custom analytics |

### Traffic Patterns

- **REST APIs**: Synchronous requests for voice cloning, SFX, music generation
- **WebSocket Streams**: Real-time TTS streaming, bidirectional STT
- **File Uploads**: Audio file uploads for cloning and STT (up to 50MB)
- **High Throughput**: Audio streaming at 10K+ concurrent connections

---

## Decision

We will use **Kong Gateway (Open Source)** self-managed on Amazon EKS (Elastic Kubernetes Service).

### Deployment Architecture

```
                    ┌─────────────────────────────────────┐
                    │           CloudFront CDN            │
                    │    (DDoS protection, caching)       │
                    └─────────────┬───────────────────────┘
                                  │
                    ┌─────────────▼───────────────────────┐
                    │      AWS Network Load Balancer      │
                    │      (NLB - Layer 4)                │
                    └─────────────┬───────────────────────┘
                                  │
        ┌─────────────────────────┼─────────────────────────┐
        │                         │                         │
┌───────▼────────┐      ┌────────▼─────────┐      ┌────────▼────────┐
│   Kong GW      │      │    Kong GW       │      │    Kong GW      │
│   (HTTP)       │      │    (WebSocket)   │      │    (HTTP)       │
│   Pod 1        │      │    Pod 2         │      │    Pod 3        │
└───────┬────────┘      └────────┬─────────┘      └────────┬────────┘
        │                        │                         │
        └────────────────────────┼─────────────────────────┘
                                 │
                    ┌────────────▼───────────────────────┐
                    │     Kong Ingress Controller        │
                    │     (Kubernetes-native routing)    │
                    └────────────┬───────────────────────┘
                                 │
        ┌────────────────────────┼────────────────────────┐
        │                        │                        │
┌───────▼────────┐      ┌────────▼────────┐      ┌───────▼────────┐
│  API Services  │      │  API Services   │      │  API Services  │
│  (TTS/STT)     │      │  (Streaming)    │      │  (Other)       │
└────────────────┘      └─────────────────┘      └────────────────┘
```

### Kong Configuration

```yaml
# kong.yml - declarative configuration
_format_version: "3.0"

services:
  - name: tts-api
    url: http://tts-service:8080
    routes:
      - name: tts-route
        paths:
          - /v1/tts
        methods:
          - POST
    plugins:
      - name: rate-limiting
        config:
          minute: 60
          policy: redis
          redis_host: redis-cache
      - name: key-auth
        config:
          key_names:
            - Authorization
      - name: cors
        config:
          origins:
            - "https://console.sawt.ai"
            - "https://*.sawt.ai"
          methods:
            - GET
            - POST
            - OPTIONS
          max_age: 3600

  - name: streaming-tts
    url: http://streaming-service:8080
    protocol: ws
    routes:
      - name: streaming-tts-route
        paths:
          - /v1/stream/tts
        strip_path: false
    plugins:
      - name: rate-limiting
        config:
          minute: 120
          policy: redis
      - name: key-auth
```

---

## Alternatives Considered

### Detailed Comparison

| Gateway | WebSocket | Rate Limiting | Auth | K8s Native | Custom Plugins | Cost Model | Verdict |
|---------|-----------|---------------|------|------------|----------------|------------|---------|
| **AWS API Gateway (HTTP)** | ❌ No | ✅ Built-in | ✅ IAM/Cognito | ✅ EKS integration | ❌ Limited | Pay per request | ❌ Rejected |
| **AWS API Gateway (WebSocket)** | ✅ Yes | ⚠️ Separate product | ✅ IAM | ✅ Yes | ❌ Very limited | Pay per message | ❌ Rejected |
| **Kong Gateway** | ✅ Native | ✅ Advanced | ✅ OAuth/JWT/LDAP | ✅ KIC | ✅ Lua/Go plugins | Free (OSS) | ✅ **Accepted** |
| **Traefik** | ✅ Yes | ⚠️ Basic | ✅ Basic | ✅ Native | ⚠️ Middleware | Free | ❌ Rejected |
| **Envoy + Custom Control Plane** | ✅ Yes | ⚠️ Complex | ⚠️ Complex | ✅ Yes | ✅ C++/Lua/WASM | Free | ❌ Rejected |
| **NGINX + Lua** | ✅ Yes | ⚠️ Manual | ⚠️ Manual | ⚠️ Manual | ✅ Lua | Free | ❌ Rejected |

---

## Why Kong Gateway

### 1. Native WebSocket Support

WebSocket support is **critical** for Sawt AI's streaming capabilities:

```lua
-- Custom Kong plugin for WebSocket connection management
local WebSocketHandler = {
  VERSION = "1.0.0",
  PRIORITY = 1000,
}

function WebSocketHandler:access(conf)
  -- Validate API key before WebSocket upgrade
  local api_key = kong.request.get_header("Authorization")
  if not validate_key(api_key) then
    return kong.response.exit(401, { message = "Invalid API key" })
  end

  -- Set upstream headers for authentication
  kong.service.request.set_header("X-User-ID", get_user_id(api_key))
  kong.service.request.set_header("X-Plan-Tier", get_plan_tier(api_key))
end

return WebSocketHandler
```

Unlike AWS API Gateway where WebSocket APIs are a completely separate product with different limitations, Kong handles HTTP and WebSocket uniformly.

### 2. Plugin Ecosystem

Kong's plugin ecosystem provides out-of-the-box solutions:

| Plugin | Purpose | Configuration |
|--------|---------|---------------|
| `rate-limiting` | Per-user rate limits | Redis-backed, sliding window |
| `key-auth` | API key validation | Custom key extraction |
| `jwt` | JWT verification | RS256 with JWKS |
| `cors` | Cross-origin handling | Dynamic origin allowlist |
| `prometheus` | Metrics export | Latency, throughput, errors |
| `file-log` | Request logging | Structured JSON logs |
| `request-transformer` | Header/body modification | Add internal headers |
| `response-transformer` | Response modification | Error standardization |

### 3. Kubernetes Native (KIC)

Kong Ingress Controller (KIC) integrates seamlessly with EKS:

```yaml
# Kubernetes Ingress with Kong annotations
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: sawt-api-ingress
  annotations:
    konghq.com/strip-path: "true"
    konghq.com/plugins: rate-limiting, key-auth, cors
spec:
  ingressClassName: kong
  rules:
  - host: api.sawt.ai
    http:
      paths:
      - path: /v1/tts
        pathType: Prefix
        backend:
          service:
            name: tts-service
            port:
              number: 8080
```

### 4. No AWS Vendor Lock-in

Using Kong instead of AWS API Gateway provides:
- **Portability**: Can migrate to any Kubernetes cluster (GCP, Azure, on-prem)
- **Cost Predictability**: No per-request pricing surprises at scale
- **Customization**: Full control over request/response processing
- **Feature Velocity**: Not blocked by AWS roadmap priorities

### 5. gRPC Support for Internal Routing

Kong supports gRPC for efficient internal service communication:

```yaml
services:
  - name: model-service-grpc
    url: grpc://triton-inference:8001
    protocol: grpc
    routes:
      - name: model-inference-route
        protocols:
          - grpc
        paths:
          - /inference.GRPCInferenceService
```

---

## Why Not AWS API Gateway

### Critical Limitations

| Limitation | Impact on Sawt AI |
|------------|-------------------|
| **29-Second Timeout** | TTS generation for long text (>30s audio) would timeout |
| **WebSocket as Separate Product** | Different pricing, different limits, separate configuration |
| **Limited Customization** | Cannot implement Arabic-specific request processing |
| **Payload Size Limits** | 10MB limit for HTTP APIs, 128KB for WebSocket messages |
| **Cold Start Latency** | Adds 50-100ms to first request |
| **Vendor Lock-in** | Hard to migrate away from AWS |

### Cost Comparison (10K concurrent users)

| Gateway | Monthly Cost Estimate |
|---------|----------------------|
| AWS API Gateway (HTTP + WebSocket) | $8,000 - $15,000 |
| Kong Gateway (EKS compute) | $2,000 - $4,000 |
| **Savings with Kong** | **~70%** |

---

## Consequences

### Positive Consequences ✅

| Aspect | Benefit |
|--------|---------|
| **Full Control** | Complete control over routing, authentication, and request processing |
| **WebSocket Excellence** | Native, unified WebSocket support without product boundaries |
| **Extensibility** | Custom Lua/Go plugins for Arabic-specific needs |
| **Performance** | No cold starts, predictable latency |
| **Cost Efficiency** | Significantly lower costs at scale vs. managed API Gateway |
| **Observability** | Prometheus metrics, structured logging, distributed tracing |
| **Multi-Protocol** | HTTP, HTTPS, WebSocket, gRPC in single gateway |
| **Gradual Migration** | Can migrate services incrementally with Kong's routing |

### Negative Consequences ⚠️

| Aspect | Challenge | Mitigation |
|--------|-----------|------------|
| **Operational Overhead** | Must manage Kong deployment, upgrades, scaling | Kong Ingress Controller automates most operations |
| **Kong Expertise Required** | Team must learn Kong configuration and plugin development | Training, documentation, hiring |
| **High Availability Setup** | Must configure multi-AZ deployment, database (PostgreSQL) for Kong | Terraform automation, managed RDS |
| **Security Responsibility** | Responsible for patching, WAF rules, DDoS protection | CloudFront in front, automated security scanning |
| **Scaling Complexity** | Must tune Kong for high connection counts | Horizontal Pod Autoscaling, connection pooling |

### Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| Kong becomes bottleneck | Low | High | Horizontal scaling, connection limits tuning |
| Plugin development delays | Medium | Medium | Start with built-in plugins, custom ones later |
| PostgreSQL for Kong fails | Low | Critical | Multi-AZ RDS, read replicas, automated failover |
| WebSocket connection limits | Medium | High | Connection pooling, load balancing across pods |
| Upgrade downtime | Low | Medium | Blue-green deployments, Kong's zero-downtime upgrades |

---

## Implementation Phases

### Phase 1: Basic Gateway (Week 1-2)
- Deploy Kong with KIC on EKS
- Configure basic routing for REST APIs
- Implement API key authentication

### Phase 2: Advanced Features (Week 3-4)
- Rate limiting with Redis backend
- CORS configuration
- Request/response logging

### Phase 3: WebSocket Support (Week 5-6)
- WebSocket route configuration
- Connection management
- Streaming TTS integration

### Phase 4: Production Hardening (Week 7-8)
- Prometheus metrics
- Custom plugins
- Performance tuning

---

## Related Documents

- [HLD-003: API Gateway Architecture](../02-hld/hld-003-api-gateway.md)
- [ADR-001: Monorepo vs Multi-Repo](./ADR-001-monorepo-vs-multirepo.md)
- [ADR-003: Model Serving Infrastructure](./ADR-003-model-serving-infrastructure.md)
- [Kong Documentation](https://docs.konghq.com/)
- [Kong Ingress Controller](https://docs.konghq.com/kubernetes-ingress-controller/)

---

## Decision Log

| Date | Event |
|------|-------|
| 2026-03-11 | Decision to use Kong Gateway (Open Source) on EKS |
| 2026-03-11 | Decision to use Kong Ingress Controller for K8s integration |

---

## Notes

This decision should be revisited if:
- Kong's operational overhead becomes unacceptable
- AWS API Gateway adds unified WebSocket support with higher timeouts
- Traffic patterns shift significantly (e.g., 100K+ concurrent connections)

Consider Kong Enterprise if advanced features become necessary (e.g., developer portal, advanced analytics, OIDC).
