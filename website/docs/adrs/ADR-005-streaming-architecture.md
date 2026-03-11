---
sidebar_position: 5
title: "ADR-005: Streaming Architecture"
---

# ADR-005: Streaming Architecture

## Status

**Accepted** | Proposed: 2024-01-15 | Accepted: 2024-01-22

## Context

Sawt AI is an Arabic-first Voice AI platform serving approximately 1000 concurrent users on AWS EKS. The platform exposes foundation audio models (TTS, STT, Voice Cloning) as REST endpoints and requires real-time audio streaming across three distinct contexts:

1. **Client-to-Platform Streaming**: TTS/STT streaming between end-user clients (web browsers, mobile apps, SDKs) and the Sawt AI platform
2. **Internal Service-to-Service Streaming**: High-throughput streaming between platform services and GPU inference endpoints
3. **Bidirectional Real-Time Audio**: Low-latency bidirectional audio for conversational AI agents and multi-agent meetings

### Latency Requirements

| Use Case | Target Latency | Description |
|----------|---------------|-------------|
| TTS Time-to-First-Byte (TTFB) | < 200ms | First audio chunk delivered |
| Agent Turn-Around Time | < 500ms | User speech → Agent response audio |
| Meeting Audio Latency | < 300ms | End-to-end audio latency in meetings |

### Constraints

- Must support Arabic language audio with proper handling of diacritics and dialects
- Must work across web browsers, iOS, Android, and server-side integrations
- Must scale to 1000+ concurrent streaming sessions
- Must integrate with existing EKS-based Kubernetes infrastructure
- Must support both streaming and non-streaming API patterns

## Decision

We will adopt a **multi-protocol streaming architecture** using three complementary technologies:

| Context | Protocol | Technology | Purpose |
|---------|----------|------------|---------|
| Client ↔ Platform | WebSocket | Native + Socket.IO | TTS/STT streaming to browsers/SDKs |
| Service ↔ Service | gRPC Streaming | gRPC with protobuf | Internal high-performance streaming |
| Real-Time Agents/Meetings | WebRTC | LiveKit | Bidirectional audio with media processing |

### Architecture Overview

```mermaid
flowchart TB
    subgraph Clients["Client Layer"]
        Web[Web Browser]
        Mobile[iOS/Android]
        SDK[Python/TS SDK]
    end

    subgraph Edge["Edge Layer (EKS)"]
        WS[WebSocket Gateway<br/>TTS/STT Streaming]
        LK[LiveKit Server<br/>Real-time Audio]
    end

    subgraph Services["Service Layer (EKS)"]
        API[API Gateway<br/>REST + WebSocket]
        ASR[ASR Service]
        TTS[TTS Service]
        AGENT[Agent Runtime]
        MEET[Meeting Orchestrator]
    end

    subgraph Inference["Inference Layer (EKS/GPU)"]
        GPU1[Whisper ASR<br/>GPU Pods]
        GPU2[TTS Models<br/>GPU Pods]
        GPU3[LLM Inference<br/>GPU Pods]
    end

    Web -->|WebSocket| WS
    Mobile -->|WebSocket| WS
    SDK -->|WebSocket| WS

    Web -->|WebRTC| LK
    Mobile -->|WebRTC| LK

    WS -->|gRPC Streaming| GPU1
    WS -->|gRPC Streaming| GPU2

    ASR -->|gRPC Streaming| GPU1
    TTS -->|gRPC Streaming| GPU2
    AGENT -->|gRPC Streaming| GPU3

    LK <-->|SIP/PSTN| Phone[Phone Network]
    LK <-->|Media| AGENT
    LK <-->|Media| MEET
```

### Protocol Selection Rationale

#### 1. WebSocket for Client-Facing Streaming

**Why WebSocket:**
- Universal browser support (no plugins required)
- Native support in all target SDK languages (Python, TypeScript, Swift, Kotlin, Flutter)
- Simple mental model for developers integrating with Sawt AI
- Works through corporate firewalls and proxies
- Well-understood by the development team

**Implementation Pattern:**
```
Client → WebSocket Upgrade → API Gateway → ASR/TTS Service → gRPC → GPU Inference
         ↑______________________________________________________________|
         (Streaming audio chunks both directions)
```

**Latency Characteristics:**
- Connection establishment: 1-2 RTT
- Per-chunk overhead: ~2-6 bytes (WebSocket frame)
- Typical TTS TTFB: 150-200ms (including WebSocket overhead)

#### 2. gRPC Streaming for Internal Services

**Why gRPC Streaming:**
- Binary protobuf serialization (smaller payload than JSON)
- HTTP/2 multiplexing reduces connection overhead
- Strongly typed contracts with code generation
- Bidirectional streaming support for real-time STT
- Better performance for service-to-service communication

**Streaming Patterns Used:**
- **Server Streaming**: TTS (send text, receive audio chunks)
- **Client Streaming**: STT (send audio chunks, receive final transcript)
- **Bidirectional Streaming**: Real-time STT (audio chunks ↔ partial transcripts)

**Performance Comparison:**

| Metric | REST/JSON | gRPC/Protobuf | Improvement |
|--------|-----------|---------------|-------------|
| Payload Size | 100% | ~30% | 70% reduction |
| Serialization | ~1ms | ~0.1ms | 10x faster |
| Connection Reuse | No | Yes (HTTP/2) | Reduced overhead |
| Streaming Latency | Higher | Lower | Better for real-time |

#### 3. WebRTC (LiveKit) for Real-Time Bidirectional Audio

**Why WebRTC via LiveKit:**
- Purpose-built for real-time audio with <300ms latency
- Built-in echo cancellation (AEC) and noise suppression (NS)
- Adaptive bitrate and network congestion handling
- Native SDKs for all platforms (Web, iOS, Android, Flutter, React Native)
- SIP/PSTN integration for phone calls
- Server-side agent framework for AI participants

**LiveKit Components:**

```mermaid
flowchart LR
    subgraph LiveKit["LiveKit Infrastructure"]
        SFU[SFU Server<br/>Selective Forwarding Unit]
        TURN[TURN Server<br/>NAT Traversal]
        SIGNAL[Signaling Server<br/>WebSocket]
    end

    subgraph Agents["AI Agents"]
        STT[STT Agent<br/>Speech-to-Text]
        LLM[LLM Agent<br/>Language Model]
        TTS_AG[TTS Agent<br/>Text-to-Speech]
    end

    User[User Client<br/>Web/Mobile/Phone] -->|WebRTC| SFU
    SFU -->|Audio Track| STT
    STT -->|Text| LLM
    LLM -->|Response| TTS_AG
    TTS_AG -->|Audio Track| SFU
    SFU -->|WebRTC| User
```

**Audio Pipeline Latency Budget:**

| Component | Latency Budget | Notes |
|-----------|---------------|-------|
| Network (WebRTC) | 50-100ms | Depends on geography |
| STT Processing | 100-200ms | Streaming Whisper |
| LLM Inference | 100-300ms | Depends on model size |
| TTS Inference | 100-200ms | First chunk generation |
| Buffer/Overhead | 50ms | Jitter buffer, processing |
| **Total Target** | **< 500ms** | End-to-end agent response |

## Consequences

### Positive Consequences

1. **Optimal Protocol Per Use Case**
   - WebSocket provides the best developer experience for client integrations
   - gRPC delivers maximum performance for internal service communication
   - WebRTC offers unmatched real-time audio quality for conversational AI

2. **Proven Technology Stack**
   - WebSocket is battle-tested and universally supported
   - gRPC is the industry standard for microservices communication
   - LiveKit is production-proven (used by OpenAI, Character.AI, and others)

3. **Scalability**
   - Each protocol can scale independently based on demand
   - WebSocket connections are stateful but lightweight
   - gRPC connections are multiplexed and efficient
   - LiveKit SFU scales horizontally for media routing

4. **Flexibility**
   - Can optimize each protocol stack independently
   - Can upgrade or replace individual components without affecting others
   - Supports future use cases (e.g., video) within LiveKit framework

5. **Performance**
   - Meets all latency targets: TTS <200ms, Agent <500ms, Meeting <300ms
   - Efficient resource utilization on GPU inference nodes
   - Minimal audio quality degradation in real-time scenarios

### Negative Consequences

1. **Operational Complexity**
   - Three distinct protocol stacks to maintain and monitor
   - Different debugging tools and techniques required for each
   - Increased cognitive load for operations team

2. **Development Complexity**
   - Developers must understand when to use which protocol
   - Multiple client libraries to maintain and document
   - Cross-protocol integration testing required

3. **Infrastructure Overhead**
   - WebSocket requires sticky sessions or shared state
   - gRPC requires HTTP/2 load balancer configuration
   - LiveKit requires dedicated infrastructure (SFU, TURN, signaling)

4. **Security Surface Area**
   - Three different authentication/authorization mechanisms
   - Different TLS/encryption configurations per protocol
   - Increased attack surface to monitor and secure

### Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| Protocol interoperability issues | Medium | High | Clear API design boundaries; comprehensive integration tests |
| LiveKit vendor lock-in | Low | Medium | Abstract media transport interface; evaluate alternatives annually |
| WebSocket scaling bottlenecks | Medium | High | Horizontal pod autoscaling; connection limits per pod; Redis for shared state |
| gRPC version compatibility | Low | Medium | Pin versions in go.mod; automated dependency updates with testing |
| Debugging complexity | High | Medium | Distributed tracing (Jaeger); protocol-specific logging; runbooks |
| Team expertise gaps | Medium | High | Training sessions; documentation; pair programming |

### Monitoring Strategy

```mermaid
flowchart TB
    subgraph Monitoring["Monitoring Stack"]
        PROM[Prometheus]
        GRAF[Grafana]
        JAEG[Jaeger]
        ALERT[AlertManager]
    end

    subgraph Metrics["Key Metrics"]
        WS_M[WebSocket Metrics<br/>Connections, Latency, Errors]
        GRPC_M[gRPC Metrics<br/>QPS, Latency, Status Codes]
        LK_M[LiveKit Metrics<br/>Rooms, Participants, Audio Quality]
    end

    WS_M --> PROM
    GRPC_M --> PROM
    LK_M --> PROM

    PROM --> GRAF
    PROM --> ALERT
```

**Critical Metrics to Track:**

| Protocol | Metric | Threshold | Alert |
|----------|--------|-----------|-------|
| WebSocket | Connection count | >80% capacity | Warning |
| WebSocket | Message latency p99 | >100ms | Critical |
| gRPC | Request latency p99 | >50ms | Warning |
| gRPC | Error rate | >0.1% | Critical |
| LiveKit | Room count | >80% capacity | Warning |
| LiveKit | Audio latency | >300ms | Critical |
| LiveKit | Packet loss | >1% | Warning |

## Alternatives Considered

### Alternative 1: WebSocket-Only Architecture

**Rejected**: While simpler, WebSocket is not optimal for internal service communication (text-based, higher overhead) and lacks the media processing capabilities needed for real-time audio (no built-in AEC/NS).

### Alternative 2: gRPC-Only Architecture

**Rejected**: gRPC has limited browser support (requires gRPC-Web proxy) and poor developer experience for client integrations. Not suitable for direct client connections.

### Alternative 3: Server-Sent Events (SSE)

**Rejected**: SSE is unidirectional (server-to-client only), making it unsuitable for bidirectional streaming use cases like STT. Also lacks binary support efficiently.

### Alternative 4: WebRTC-Only Architecture

**Rejected**: WebRTC is overkill for simple TTS/STT streaming and adds unnecessary complexity for non-real-time use cases. Also has higher connection establishment overhead.

## Related Decisions

- ADR-003: API Gateway Architecture
- ADR-008: Agent Runtime & Real-Time Media Technology
- ADR-009: GPU Inference Scaling Strategy

## References

- [WebSocket RFC 6455](https://tools.ietf.org/html/rfc6455)
- [gRPC Documentation](https://grpc.io/docs/)
- [LiveKit Documentation](https://docs.livekit.io/)
- [WebRTC Specification](https://www.w3.org/TR/webrtc/)
- ElevenLabs Streaming API Design Patterns
