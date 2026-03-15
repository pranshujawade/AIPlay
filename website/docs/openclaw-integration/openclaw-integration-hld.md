---
sidebar_position: 2
title: "Integration HLD"
---

# OpenClaw Integration High-Level Design (HLD)

**Document ID:** HLD-OC-001
**Version:** 1.0
**Status:** Draft
**Date:** 2026-03-15
**Author:** Architecture Team
**Reviewers:** CTO, VP Engineering, Security Lead

---

## 1. Document References

| Document | ID | Version | Description |
|----------|-----|---------|-------------|
| System Architecture HLD | HLD-SawtAI-001 | 1.2 | Sawt AI system-wide architecture |
| Integration Strategy | STRAT-OC-001 | 1.0 | Approach evaluation and phased plan |
| OpenClaw Integration LLD | LLD-OC-001 | 1.0 | Detailed implementation design |
| OpenClaw Security Threat Model | SEC-OC-001 | 1.0 | STRIDE analysis and hardening |
| Conversational Agents LLD | LLD-AGENTS-001 | 1.0 | Existing agent platform design |
| TTS Service LLD | LLD-TTS-001 | 1.0 | Text-to-speech service design |
| STT Service LLD | LLD-STT-001 | 1.0 | Speech-to-text service design |
| ADR-008 | ADR-008 | 1.0 | Agent Runtime Technology (LiveKit) |

---

## 2. Executive Summary

This HLD defines the architecture for integrating Sawt AI's Arabic Voice AI platform with OpenClaw, an open-source personal AI assistant framework. The integration creates a new distribution channel for Sawt AI services through 13+ messaging platforms while maintaining security boundaries, data sovereignty, and billing integrity.

### Scope

| In Scope | Out of Scope |
|----------|-------------|
| TTS/STT provider integration via OpenAI-compatible API | Forking or modifying OpenClaw core |
| ClawHub skill for full Sawt AI API exposure | Multi-Agent Meeting Rooms via OpenClaw (use LiveKit) |
| Webhook + hook event pipeline for audio workflows | OpenClaw Gateway hosting for customers |
| Security architecture for the integration boundary | Replacing OpenClaw's agent runtime with Sawt AI's |
| Voice Call plugin configuration with Sawt AI TTS | Mobile node (iOS/Android) development |

---

## 3. System Context (C4 Level 1)

### 3.1 Integration Context Diagram

```mermaid
flowchart TB
    developer["Developer\n(Installs Sawt AI skill,\nconfigures TTS/STT)"]
    endUser["End User\n(Interacts via messaging channels)"]
    phoneCaller["Phone Caller\n(Voice calls via Twilio/Telnyx)"]

    sawtAI["Sawt AI Platform\nArabic-first Voice AI:\nTTS, STT, Cloning, Dubbing, Agents"]
    openClaw["OpenClaw Instance\nSelf-hosted AI assistant:\nGateway, Agent Runtime, Skills"]

    whatsapp["WhatsApp"]
    telegram["Telegram"]
    slack["Slack"]
    discord["Discord"]
    twilio["Twilio / Telnyx"]
    clawhub["ClawHub\n(Skill marketplace)"]
    llm["LLM Provider\n(Claude / GPT / Self-hosted)"]

    developer -->|Configures via SSH/CLI| openClaw
    developer -->|Publishes skill via HTTPS| clawhub
    endUser -->|WhatsApp| whatsapp
    endUser -->|Telegram| telegram
    endUser -->|Slack| slack
    endUser -->|Discord| discord
    phoneCaller -->|PSTN/SIP| twilio

    whatsapp -->|WebSocket| openClaw
    telegram -->|WebSocket| openClaw
    slack -->|WebSocket| openClaw
    discord -->|WebSocket| openClaw
    twilio -->|WebSocket/SIP| openClaw

    openClaw -->|"TTS/STT/Cloning API (HTTPS)"| sawtAI
    openClaw -->|"LLM inference (HTTPS)"| llm
    sawtAI -->|"Webhook events (HTTPS)"| openClaw
    clawhub -->|"Skill delivery (HTTPS)"| openClaw

    style sawtAI fill:#e3f2fd,stroke:#1565c0
    style openClaw fill:#f3e5f5,stroke:#7b1fa2
    style whatsapp fill:#e8f5e9,stroke:#2e7d32
    style telegram fill:#e8f5e9,stroke:#2e7d32
    style slack fill:#e8f5e9,stroke:#2e7d32
    style discord fill:#e8f5e9,stroke:#2e7d32
    style twilio fill:#fff3e0,stroke:#e65100
```

### 3.2 Actor Interaction Matrix

| Actor | Interacts With | Protocol | Data Exchanged | Direction |
|-------|---------------|----------|----------------|-----------|
| End User | Messaging Channels | WhatsApp/Telegram/etc. | Text, audio, images | Bidirectional |
| Messaging Channels | OpenClaw Gateway | WebSocket | Messages, media attachments | Bidirectional |
| OpenClaw Agent | Sawt AI TTS API | HTTPS REST | Text → Audio bytes | Request/Response |
| OpenClaw Agent | Sawt AI STT API | HTTPS REST | Audio bytes → Transcript | Request/Response |
| OpenClaw Skill | Sawt AI Full API | HTTPS REST | TTS, STT, cloning, dubbing commands | Request/Response |
| Sawt AI Backend | OpenClaw Webhook | HTTPS POST | Event notifications (voicemail, transcription complete) | Push |
| OpenClaw Hook | Sawt AI API | HTTPS REST | Audio processing requests | Request/Response |
| Phone Caller | Twilio/Telnyx | PSTN/SIP | Voice audio stream | Bidirectional |
| Twilio/Telnyx | OpenClaw Voice Call Plugin | WebSocket/SIP | Audio stream + call control | Bidirectional |
| Developer | ClawHub | HTTPS | Skill package | Publish |

---

## 4. Container Diagram (C4 Level 2)

### 4.1 Integration Architecture

```mermaid
flowchart TB
    user["End User"]

    subgraph channels["Messaging Channels"]
        wa["WhatsApp Adapter\n(QR Bridge)"]
        tg["Telegram Adapter\n(Bot API)"]
        sl["Slack Adapter\n(OAuth App)"]
        wc["WebChat\n(Embedded)"]
    end

    subgraph oclaw["OpenClaw Instance - User Machine"]
        gateway["Gateway\nNode.js, WebSocket\nPort 18789, loopback only"]
        agent["Agent Runtime\nPi Runtime, RPC\nLLM reasoning"]
        memory["Memory Store\nSQLite + Vector"]
        skills["Sawt AI Skill\nSKILL.md + Shell"]
        hooks["Audio Hooks\nTypeScript"]
        voicecall["Voice Call Plugin\nTwilio/Telnyx"]
    end

    subgraph sawtPlatform["Sawt AI Platform - Cloud"]
        apiGW["API Gateway\nKong"]
        ttsAPI["TTS Service\nPython/FastAPI\nOpenAI-compatible"]
        sttAPI["STT Service\nPython/FastAPI\nWhisper-compatible"]
        cloningAPI["Voice Cloning\nConsent-verified"]
        dubbingAPI["Dubbing Pipeline"]
        voiceLib["Voice Library"]
        billing["Billing Service\nUsage metering"]
        webhookSvc["Webhook Service\nOutbound events"]
    end

    sawtDB[("PostgreSQL\nUsers, billing")]
    sawtS3[("S3\nAudio files")]

    user --> wa & tg & sl & wc
    wa & tg & sl & wc --> gateway
    gateway --> agent
    agent --> skills & memory
    gateway --> hooks & voicecall
    skills & hooks & voicecall --> apiGW
    apiGW --> ttsAPI & sttAPI & cloningAPI & dubbingAPI & voiceLib & billing
    webhookSvc --> gateway
    ttsAPI & sttAPI & cloningAPI --> sawtS3
    billing --> sawtDB

    style oclaw fill:#f3e5f5,stroke:#7b1fa2
    style sawtPlatform fill:#e3f2fd,stroke:#1565c0
    style channels fill:#e8f5e9,stroke:#2e7d32
```

---

## 5. Component Mapping

### 5.1 Sawt AI ↔ OpenClaw Component Alignment

| Sawt AI Component | OpenClaw Component | Integration Pattern | Data Flow |
|-------------------|--------------------|--------------------| ----------|
| TTS Service | `messages.tts` config | Provider replacement via `baseUrl` | Text → Sawt AI → Audio → OpenClaw → Channel |
| STT Service | Audio transcription pipeline | Provider replacement via `baseUrl` | Audio → Sawt AI → Transcript → OpenClaw → Agent |
| Voice Cloning | Sawt AI Skill (exec tool) | Skill-mediated API call | User request → Skill → Sawt AI → Clone result |
| Voice Library | Sawt AI Skill (exec tool) | Skill-mediated API call | Query → Skill → Sawt AI → Voice list |
| Dubbing Pipeline | Sawt AI Skill (exec tool) | Skill-mediated API call (async) | Media URL → Skill → Sawt AI → Job ID → Poll |
| Agent Runtime | OpenClaw Agent Runtime | Independent (no overlap) | N/A — Sawt AI agents run on LiveKit, not OpenClaw |
| Billing/Metering | N/A | Transparent — metered at Sawt AI API Gateway | Every API call from OpenClaw is metered |
| Webhook Service | `POST /hooks/agent` | HTTP push from Sawt AI to OpenClaw | Event payload → OpenClaw → Agent turn |
| Audio Processing | Custom hooks (handler.ts) | Event-driven pipeline | Audio attachment → Hook → Sawt AI STT → Enriched context |

### 5.2 Boundary Diagram

```mermaid
flowchart TB
    subgraph "Sawt AI Owns (Cloud)"
        MODELS[AI Models<br/>TTS, STT, Cloning]
        API[API Layer<br/>OpenAI-compatible]
        BILLING[Billing & Metering]
        COMPLIANCE[Compliance<br/>SOC 2, PDPL, GDPR]
        STORAGE[Audio Storage<br/>S3, encrypted]
    end

    subgraph "OpenClaw Owns (User's Machine)"
        GATEWAY[Gateway<br/>Message routing]
        AGENT_RT[Agent Runtime<br/>LLM reasoning]
        CHANNELS[Channel Adapters<br/>13+ platforms]
        LOCAL_MEM[Local Memory<br/>SQLite + Vector]
        TOOLS[Tool Execution<br/>Sandboxed]
    end

    subgraph "Shared Responsibility"
        CREDS[Credential Management<br/>API keys, env vars]
        AUDIT[Audit Logging<br/>Both sides log]
        LATENCY[Latency Budget<br/>Network + inference]
    end

    API <-->|HTTPS/REST| GATEWAY
    BILLING ---|Meters every call| API
    MODELS ---|Serves| API
    AGENT_RT ---|Calls| API
    CHANNELS ---|Routes to| GATEWAY

    style MODELS fill:#e1f5fe
    style API fill:#e1f5fe
    style BILLING fill:#e1f5fe
    style COMPLIANCE fill:#e1f5fe
    style STORAGE fill:#e1f5fe
    style GATEWAY fill:#f3e5f5
    style AGENT_RT fill:#f3e5f5
    style CHANNELS fill:#f3e5f5
    style LOCAL_MEM fill:#f3e5f5
    style TOOLS fill:#f3e5f5
    style CREDS fill:#fff3e0
    style AUDIT fill:#fff3e0
    style LATENCY fill:#fff3e0
```

---

## 6. Data Flow Architecture

### 6.1 Primary Data Flows

#### Flow 1: Text-to-Speech via OpenClaw

```mermaid
sequenceDiagram
    participant U as User (WhatsApp)
    participant OC as OpenClaw Gateway
    participant AR as Agent Runtime
    participant LLM as LLM Provider
    participant SAWT as Sawt AI TTS API
    participant S3 as Sawt AI S3

    U->>OC: "Say hello in Arabic"
    OC->>AR: Message + session context
    AR->>LLM: Prompt + tools
    LLM-->>AR: "مرحباً، كيف حالك؟"
    AR-->>OC: Response text
    OC->>SAWT: POST /v1/audio/speech<br/>{model: "sawt-tts-v2", voice: "gulf-male-01", input: "مرحباً، كيف حالك؟"}
    SAWT->>S3: Store generated audio
    SAWT-->>OC: Audio bytes (opus/mp3)
    OC->>U: Audio message
```

**Latency Budget:**

| Hop | Target | Notes |
|-----|--------|-------|
| User → OpenClaw | ~50ms | Local network / cellular |
| OpenClaw → LLM | ~200-500ms | Depends on model + provider |
| OpenClaw → Sawt AI TTS | ~150-300ms | Network + inference |
| Sawt AI TTS → Audio generation | ~100-200ms | Model inference on GPU |
| OpenClaw → User | ~50ms | Local network / cellular |
| **Total** | **~550-1100ms** | Target: < 1000ms P95 |

#### Flow 2: Speech-to-Text via OpenClaw

```mermaid
sequenceDiagram
    participant U as User (Telegram)
    participant OC as OpenClaw Gateway
    participant SAWT_STT as Sawt AI STT API
    participant AR as Agent Runtime
    participant LLM as LLM Provider

    U->>OC: Voice message (audio file)
    OC->>SAWT_STT: POST /v1/audio/transcriptions<br/>{file: audio.ogg, model: "sawt-stt-v2", language: "ar"}
    SAWT_STT-->>OC: {text: "أريد حجز رحلة إلى دبي", language: "ar", dialect: "gulf"}
    OC->>AR: Transcript + dialect metadata + session context
    AR->>LLM: Prompt with Arabic context
    LLM-->>AR: Response
    AR-->>OC: Text response
    OC->>U: Text or audio reply
```

#### Flow 3: Voice Cloning via Skill

```mermaid
sequenceDiagram
    participant U as User (Discord)
    participant OC as OpenClaw Gateway
    participant AR as Agent Runtime
    participant SK as Sawt AI Skill
    participant SAWT as Sawt AI Cloning API

    U->>OC: "Clone my voice from these samples" + audio attachments
    OC->>AR: Message + media paths
    AR->>AR: Check: User confirmed consent?
    AR->>U: "Please confirm you have the right to clone this voice. Reply YES to proceed."
    U->>OC: "YES"
    OC->>AR: Consent confirmed
    AR->>SK: exec voice-clone.sh "user-voice" "sample1.mp3" "sample2.mp3"
    SK->>SAWT: POST /v1/voices/clone<br/>{name, samples[], consent_token}
    SAWT->>SAWT: Validate consent token
    SAWT->>SAWT: Process voice embedding
    SAWT-->>SK: {voice_id: "vc_abc123", status: "ready"}
    SK-->>AR: Clone complete: voice_id vc_abc123
    AR-->>OC: "Your voice has been cloned! Voice ID: vc_abc123. Try: 'Speak as vc_abc123: مرحبا'"
    OC->>U: Response
```

#### Flow 4: Webhook Event Pipeline

```mermaid
sequenceDiagram
    participant SAWT as Sawt AI Backend
    participant WH as OpenClaw Webhook<br/>POST /hooks/agent
    participant GW as OpenClaw Gateway
    participant AR as Agent Runtime
    participant CH as Messaging Channel

    Note over SAWT: Async job completed (e.g., dubbing)
    SAWT->>WH: POST /hooks/agent<br/>Authorization: Bearer TOKEN<br/>{message: "Dubbing job dub_xyz completed. Output: https://...", agentId: "default"}
    WH->>GW: Authenticated event
    GW->>AR: Isolated agent turn
    AR-->>GW: "Your dubbing job is ready! Here's the output: [link]"
    GW->>CH: Route to user's channel
    CH-->>CH: Deliver notification
```

#### Flow 5: Voice Call with Sawt AI TTS

```mermaid
sequenceDiagram
    participant Caller as Phone Caller
    participant TEL as Twilio/Telnyx
    participant VC as Voice Call Plugin
    participant GW as OpenClaw Gateway
    participant AR as Agent Runtime
    participant SAWT as Sawt AI TTS API

    Caller->>TEL: Dials AI agent number
    TEL->>VC: Inbound call webhook
    VC->>GW: Route to agent
    GW->>AR: Call context + caller info

    loop Conversation turns
        TEL-->>VC: Audio stream (caller speech)
        VC->>VC: STT (via Sawt AI)
        VC->>AR: Transcript
        AR-->>VC: Response text
        VC->>SAWT: POST /v1/audio/speech<br/>{voice: "sawt-agent-voice", input: response}
        SAWT-->>VC: Audio stream
        VC->>TEL: Play audio to caller
    end

    AR->>VC: End call signal
    VC->>TEL: Hang up
```

---

## 7. Network Architecture

### 7.1 Network Topology

```
┌─────────────────────────────────────────────────────────────────────┐
│                     INTERNET / PUBLIC NETWORK                       │
│                                                                     │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────────┐  │
│  │ WhatsApp │  │ Telegram │  │  Slack   │  │ Twilio/Telnyx   │  │
│  │  Servers │  │  Servers │  │  Servers │  │ (Telephony)     │  │
│  └─────┬────┘  └─────┬────┘  └─────┬────┘  └────────┬─────────┘  │
│        │             │             │                 │            │
│        └──────┬──────┴──────┬──────┘                 │            │
│               │             │                        │            │
│  ┌────────────▼─────────────▼────────────────────────▼──────────┐ │
│  │              User's Machine / VPS                             │ │
│  │                                                               │ │
│  │  ┌─────────────────────────────────────────────────────────┐ │ │
│  │  │  Tailscale / WireGuard Mesh (Zero-Trust Network)       │ │ │
│  │  │                                                         │ │ │
│  │  │  ┌───────────────────────────────┐                     │ │ │
│  │  │  │ OpenClaw Gateway              │                     │ │ │
│  │  │  │ 127.0.0.1:18789 (loopback)   │                     │ │ │
│  │  │  │                               │                     │ │ │
│  │  │  │  Agent Runtime ◄──► Memory    │                     │ │ │
│  │  │  │  Skills ◄──► Hooks            │                     │ │ │
│  │  │  │  Voice Call Plugin            │                     │ │ │
│  │  │  └───────────────┬───────────────┘                     │ │ │
│  │  │                  │                                      │ │ │
│  │  └──────────────────┼──────────────────────────────────────┘ │ │
│  │                     │ HTTPS (TLS 1.3)                        │ │
│  └─────────────────────┼────────────────────────────────────────┘ │
│                        │                                          │
│  ┌─────────────────────▼────────────────────────────────────────┐ │
│  │              Sawt AI Cloud Platform                           │ │
│  │                                                               │ │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐   │ │
│  │  │ Cloudflare│  │  Kong    │  │  TTS     │  │  STT     │   │ │
│  │  │  (Edge)  │  │  (API GW)│  │  Service │  │  Service │   │ │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘   │ │
│  │                                                               │ │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐   │ │
│  │  │ Cloning  │  │ Dubbing  │  │ Billing  │  │ Webhook  │   │ │
│  │  │ Service  │  │ Pipeline │  │ Service  │  │ Service  │   │ │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘   │ │
│  │                                                               │ │
│  └───────────────────────────────────────────────────────────────┘ │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘
```

### 7.2 Network Security Rules

| Source | Destination | Port | Protocol | Purpose | Rule |
|--------|-------------|------|----------|---------|------|
| OpenClaw Gateway | Sawt AI API | 443 | HTTPS (TLS 1.3) | TTS/STT/Cloning API calls | ALLOW |
| Sawt AI Webhook | OpenClaw Webhook endpoint | 18789 | HTTPS | Event push | ALLOW (with Bearer token) |
| Messaging channels | OpenClaw Gateway | Dynamic | WebSocket | Message routing | ALLOW (via adapter) |
| Twilio/Telnyx | OpenClaw Voice Call Plugin | Dynamic | WebSocket/SIP | Voice call signaling + audio | ALLOW |
| OpenClaw Gateway | LLM Provider | 443 | HTTPS | Inference requests | ALLOW |
| OpenClaw Gateway | Public internet | * | * | General outbound (browser, tools) | ALLOW (sandboxed) |
| Any external | OpenClaw Gateway 18789 | 18789 | TCP | Direct gateway access | **DENY** (loopback only) |

---

## 8. Scalability Model

### 8.1 Load Characteristics

| Scenario | Messages/Day | TTS Calls/Day | STT Calls/Day | Voice Calls/Day |
|----------|-------------|---------------|---------------|-----------------|
| **Single user** | 50-200 | 20-50 | 10-30 | 0-5 |
| **Power user** | 500-1000 | 100-200 | 50-100 | 10-20 |
| **Small team (5)** | 2,000-5,000 | 500-1,000 | 200-500 | 20-50 |
| **ClawHub distribution (1K installs)** | 50K-200K | 10K-50K | 5K-20K | 500-2,000 |

### 8.2 Sawt AI API Capacity Planning

| Scale | API Calls/Day | Required Sawt AI Capacity | Estimated Revenue |
|-------|--------------|--------------------------|-------------------|
| Phase 1 (500 installs) | 25K-100K | Standard API tier | $1,000-5,000/mo |
| Phase 2 (2K installs) | 100K-500K | Scaled API tier | $5,000-25,000/mo |
| Phase 3 (5K installs) | 500K-2M | Enterprise API tier, regional endpoints | $25,000-100,000/mo |

### 8.3 Bottleneck Analysis

| Component | Bottleneck | Mitigation |
|-----------|------------|------------|
| Sawt AI TTS inference | GPU capacity for concurrent TTS requests | Auto-scaling GPU fleet, request queuing, priority lanes |
| Network latency (OpenClaw → Sawt AI) | Round-trip time for API calls | Regional API endpoints (MENA, EU, US), CDN for audio delivery |
| OpenClaw Gateway | Single-process Node.js | Per-user deployment; OpenClaw is not multi-tenant |
| LLM provider | Token generation latency | Model selection per task; smaller models for simple responses |

---

## 9. Availability & Resilience

### 9.1 Failure Modes

| Failure | Impact | Detection | Recovery |
|---------|--------|-----------|----------|
| Sawt AI API down | TTS/STT fails; text responses still work | Health check, 5xx error rate spike | Fallback to Edge TTS (degraded). Alert user. |
| OpenClaw Gateway crash | All channels disconnected | `pm2`/`systemd` watchdog | Auto-restart within 5s. Sessions persist in JSONL. |
| LLM provider down | Agent cannot reason | LLM call timeout, error rate | Fallback model chain in `openclaw.json` |
| Messaging channel outage | Users on that channel cannot reach agent | Channel adapter health check | Other channels remain operational. No cross-channel dependency. |
| Network partition (user's machine) | All services disconnected | Heartbeat failure | Queued messages delivered on reconnect (channel-dependent). |

### 9.2 Fallback Chain

```mermaid
flowchart TD
    REQ[TTS Request] --> PRIMARY[Sawt AI TTS API<br/>Primary Endpoint]
    PRIMARY -->|Success| DONE[Audio Response]
    PRIMARY -->|Failure| REGIONAL[Sawt AI TTS API<br/>Regional Fallback]
    REGIONAL -->|Success| DONE
    REGIONAL -->|Failure| EDGE[Edge TTS<br/>Degraded Quality]
    EDGE -->|Success| DONE_DEG[Audio Response<br/>+ Degradation Notice]
    EDGE -->|Failure| TEXT[Text-Only Response<br/>+ Error Notice]
```

---

## 10. Observability

### 10.1 Monitoring Points

| Layer | Metric | Source | Alert Threshold |
|-------|--------|--------|-----------------|
| **OpenClaw → Sawt AI** | API call latency (P50, P95, P99) | OpenClaw hook (quality-monitor) | P95 > 500ms |
| **OpenClaw → Sawt AI** | API error rate (4xx, 5xx) | OpenClaw hook + Sawt AI API GW | 5xx rate > 1% |
| **Sawt AI TTS** | Audio generation time | Sawt AI metrics (Prometheus) | P95 > 300ms |
| **Sawt AI STT** | Transcription accuracy (WER) | Sawt AI metrics | WER > 15% for Arabic |
| **OpenClaw Gateway** | Message throughput | OpenClaw logs (`/tmp/openclaw/`) | N/A (informational) |
| **OpenClaw Gateway** | Memory usage | System metrics | > 80% |
| **Voice Calls** | Call setup time | Voice Call plugin logs | > 3s |
| **Voice Calls** | Audio quality (MOS) | Twilio/Telnyx metrics | MOS < 3.5 |
| **Billing** | API usage vs. plan limits | Sawt AI billing service | > 80% of plan limit |

### 10.2 Logging Architecture

```mermaid
flowchart LR
    subgraph "OpenClaw (Local)"
        OC_LOGS[Gateway Logs<br/>/tmp/openclaw/]
        HOOK_LOGS[Hook Logs<br/>quality-monitor]
    end

    subgraph "Sawt AI (Cloud)"
        API_LOGS[API Access Logs<br/>Kong]
        SVC_LOGS[Service Logs<br/>TTS/STT/Cloning]
        BILL_LOGS[Billing Events<br/>Kafka]
    end

    subgraph "Observability Stack"
        GRAFANA[Grafana<br/>Dashboards]
        PROM[Prometheus<br/>Metrics]
        LOKI[Loki<br/>Log Aggregation]
        ALERT[AlertManager<br/>Notifications]
    end

    OC_LOGS -->|Ship via Promtail| LOKI
    HOOK_LOGS -->|Push metrics| PROM
    API_LOGS --> LOKI
    SVC_LOGS --> LOKI
    BILL_LOGS --> PROM

    LOKI --> GRAFANA
    PROM --> GRAFANA
    PROM --> ALERT
```

---

## 11. Deployment Architecture

### 11.1 Deployment Topology

| Component | Where | How | Managed By |
|-----------|-------|-----|------------|
| OpenClaw Gateway | User's machine / VPS | `npm i -g openclaw` or Docker | User (self-hosted) |
| Sawt AI Skill | `~/.openclaw/skills/sawt-ai/` | ClawHub install or manual | User (auto-update via ClawHub) |
| Audio Hooks | `~/.openclaw/hooks/audio-processor/` | Manual or skill-bundled | User |
| Sawt AI API | AWS (multi-region) | Kubernetes + GPU fleet | Sawt AI team |
| Sawt AI Webhook | Sawt AI cloud | Event-driven service | Sawt AI team |

### 11.2 Configuration Hierarchy

```
~/.openclaw/
├── openclaw.json          ← TTS/STT provider config, webhook token, channel settings
├── workspace/
│   ├── SOUL.md            ← Agent persona (optional Arabic tuning)
│   ├── AGENTS.md          ← Agent instructions
│   ├── TOOLS.md           ← Tool configurations
│   └── MEMORY.md          ← Persistent memory
├── skills/
│   └── sawt-ai/
│       ├── SKILL.md       ← Skill definition
│       └── scripts/       ← API wrapper scripts
├── hooks/
│   ├── audio-processor/
│   │   ├── HOOK.md        ← Event subscriptions
│   │   └── handler.ts     ← Audio routing logic
│   └── quality-monitor/
│       ├── HOOK.md
│       └── handler.ts     ← Latency/quality tracking
└── agents/
    └── default/
        └── sessions/      ← JSONL session transcripts
```

---

## 12. Technology Stack Summary

| Layer | Component | Technology | Notes |
|-------|-----------|-----------|-------|
| **Gateway** | OpenClaw Gateway | Node.js >= 22, WebSocket (`ws`) | Loopback only, Tailscale for remote |
| **Agent** | Agent Runtime | Pi runtime, RPC streaming | LLM-agnostic |
| **Memory** | Session + Vector | SQLite + vector embeddings | Hybrid BM25 + vector search |
| **Skill** | Sawt AI Skill | SKILL.md + Shell scripts | Declarative, hot-reloadable |
| **Hooks** | Audio processing | TypeScript handlers | Event-driven, async |
| **TTS** | Sawt AI TTS | Python/FastAPI, OpenAI-compatible | GPU-accelerated inference |
| **STT** | Sawt AI STT | Python/FastAPI, Whisper-compatible | Arabic-optimized models |
| **Cloning** | Sawt AI Cloning | Python/FastAPI | Consent-verified |
| **Telephony** | Voice Call Plugin | Twilio, Telnyx, Plivo | Runs inside Gateway |
| **API Gateway** | Sawt AI Edge | Kong, Cloudflare | Rate limiting, auth, DDoS |
| **Billing** | Metering | Go/Fiber, Kafka, Stripe | Per-API-call metering |
| **Observability** | Monitoring | Prometheus, Grafana, Loki | Cloud-side + local hooks |

---

## 13. Assumptions & Constraints

### 13.1 Assumptions

| ID | Assumption | Rationale |
|----|-----------|-----------|
| A1 | OpenClaw Gateway runs on the user's own machine, not Sawt AI infrastructure | Sawt AI does not host or manage OpenClaw instances |
| A2 | User's machine has outbound HTTPS access to `api.sawtai.com` | Required for all API calls; corporate firewalls may block |
| A3 | OpenClaw's OpenAI-compatible TTS/STT interface remains stable across minor versions | Integration relies on `POST /v1/audio/speech` and `POST /v1/audio/transcriptions` |
| A4 | Users will configure API keys via environment variables, not plaintext | Documentation enforces this; cannot guarantee user compliance |
| A5 | Sawt AI API regional endpoints will be available in MENA by Phase 2 | Required for < 300ms latency target from Gulf/Levant regions |
| A6 | OpenClaw's skill hot-reload mechanism does not require Gateway restart | Enables seamless skill updates without service interruption |

### 13.2 Constraints

| Constraint | Impact | Workaround |
|-----------|--------|------------|
| OpenClaw is single-tenant (one Gateway per user) | Cannot serve multiple Sawt AI customers from one instance | Each customer runs their own OpenClaw instance |
| OpenClaw Gateway binds to loopback only | Webhooks from Sawt AI need Tailscale/tunnel to reach | Document Tailscale setup; support ngrok for dev |
| Edge TTS does not support Arabic dialects well | Fallback voice quality is significantly degraded for Arabic | Prioritize Sawt AI API reliability; consider local model fallback |
| Voice Call plugin only supports Twilio, Telnyx, Plivo | No direct PSTN support without these providers | Telnyx recommended for MENA coverage |

---

## 14. Data Residency & Sovereignty

### 14.1 Data Flow by Jurisdiction

| Data Type | Origin | Processing Location | Storage Location | Retention | Sovereignty Notes |
|-----------|--------|--------------------|-----------------| ----------|-------------------|
| User text messages | User's machine | OpenClaw (local) → Sawt AI API (cloud) | Sawt AI: transient (not stored). OpenClaw: JSONL (local) | OpenClaw: user-configured. Sawt AI: request logs 30 days. | Text passes through Sawt AI cloud for TTS; processed, not stored permanently. |
| User audio messages | Messaging channel | OpenClaw (local) → Sawt AI STT API (cloud) | Sawt AI: transient (processing only). OpenClaw: local disk. | Sawt AI: audio deleted after transcription. OpenClaw: user-configured. | Audio bytes transit to Sawt AI cloud for STT processing. |
| Generated audio (TTS) | Sawt AI cloud | Sawt AI GPU cluster | Sawt AI S3 (encrypted, regional) | 24 hours default (configurable) | Generated in Sawt AI's region; delivered to OpenClaw via HTTPS. |
| Voice cloning samples | User upload via OpenClaw | Sawt AI cloud | Sawt AI S3 (encrypted) | Deleted after embedding extraction | Samples are PII (biometric); must comply with PDPL/GDPR. |
| Voice embeddings | Sawt AI processing | Sawt AI cloud | Sawt AI encrypted DB | Voice lifetime | Never transmitted to OpenClaw; stays server-side. |
| Session transcripts | OpenClaw agent | OpenClaw (local) | `~/.openclaw/agents/*/sessions/` | User-configured compaction | Stays on user's machine; never sent to Sawt AI. |
| API keys | Sawt AI dashboard | OpenClaw (local env vars) | User's machine | Until rotated | Never transmitted beyond initial HTTPS Authorization header. |

### 14.2 Regional API Deployment

| Region | API Endpoint | Primary Users | Data Residency |
|--------|-------------|---------------|----------------|
| MENA (Saudi Arabia) | `https://mena.api.sawtai.com/v1` | Gulf, Levant users | Data processed and stored in KSA (PDPL compliant) |
| EU (Frankfurt) | `https://eu.api.sawtai.com/v1` | European users | Data processed in EU (GDPR compliant) |
| US (Virginia) | `https://api.sawtai.com/v1` | Default / US users | Data processed in US |

Users configure their preferred endpoint in `openclaw.json` via the `baseUrl` field.

### 14.3 Compliance Matrix

| Regulation | Requirement | How This Architecture Complies |
|-----------|-------------|-------------------------------|
| **Saudi PDPL** | Data processing in-kingdom for Saudi residents | MENA regional endpoint processes data in KSA |
| **GDPR Art. 44** | Adequate safeguards for cross-border transfer | EU endpoint for EU users; Standard Contractual Clauses for others |
| **GDPR Art. 9** | Explicit consent for biometric data | Voice cloning consent token with server-side enforcement |
| **SOC 2 CC6.6** | Encryption of external transmissions | TLS 1.3 on all API calls; AES-256-GCM at rest |

---

## 15. Cross-References to Existing Architecture

| Existing Document | Relevant Section | Integration Touchpoint |
|-------------------|-----------------|----------------------|
| [System Architecture HLD](../02-architecture/system-architecture-hld.md) | Section 3 (Container Diagram) | OpenClaw is a new external consumer of the Audio Services container |
| [Security Architecture](../02-architecture/security-architecture.md) | Section 2.2.3 (Audio Services Threats) | All audio service threats apply to OpenClaw integration path |
| [TTS Service LLD](../04-lld/tts-service-lld.md) | API Specification | OpenClaw calls `POST /v1/audio/speech` — must be OpenAI-compatible |
| [STT Service LLD](../04-lld/stt-service-lld.md) | API Specification | OpenClaw calls `POST /v1/audio/transcriptions` — must be Whisper-compatible |
| [Voice Cloning LLD](../04-lld/voice-cloning-service-lld.md) | Consent Verification | Skill must enforce consent before calling cloning API |
| [Conversational Agents LLD](../04-lld/conversational-agents-lld.md) | Agent Runtime | OpenClaw agents are independent — no overlap with Sawt AI agent runtime |
| [API Design Guidelines](../05-api-design/api-design-guidelines.md) | Versioning, Errors | OpenClaw skill scripts must handle Sawt AI error response format |
| [Billing & Metering LLD](../04-lld/billing-and-metering-lld.md) | Metering Pipeline | Every OpenClaw API call flows through the same metering pipeline |
| [Infrastructure Architecture](../02-architecture/infrastructure-architecture.md) | GPU Serving | OpenClaw-originated TTS/STT calls compete for the same GPU capacity |
| [ADR-008: Agent Runtime](../03-adrs/ADR-008-agent-runtime-technology.md) | LiveKit Decision | OpenClaw voice calls use Twilio/Telnyx, not LiveKit — no conflict |
