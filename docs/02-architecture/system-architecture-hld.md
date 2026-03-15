# System Architecture High-Level Design (HLD)

## Sawt AI - Arabic-first Voice AI Platform

---

## Document Header

| Field | Value |
|-------|-------|
| **Document Version** | 1.0.0 |
| **Status** | Draft |
| **Last Updated** | 2026-03-11 |
| **Author** | Architecture Team |
| **Reviewers** | CTO, VP Engineering, Principal Architects |
| **Related Documents** | ADR-001 (Tech Stack), ADR-002 (GPU Strategy), ADR-003 (Multi-Agent Architecture), ADR-004 (Database Strategy) |
| **Target Audience** | Engineering Team, DevOps, Product, Security |

---

## 1. Executive Summary

This document provides the High-Level Design (HLD) for the Sawt AI platform, an Arabic-first Voice AI platform delivering ElevenLabs-grade capabilities. The architecture supports:

- **~1,000 concurrent users** (Series A scale)
- **Foundation models**: TTS, STT, Voice Cloning, Music, SFX, Isolation
- **Unique differentiator**: Multi-Agent Meeting Rooms with real-time AI agent discussions
- **Multi-modal delivery**: REST API, WebSocket streaming, Phone (Twilio), WebRTC (LiveKit)

The architecture follows a **layered approach** with clear separation between control plane (business logic) and data plane (audio processing), enabling independent scaling and high availability.

---

## 2. System Context Diagram (C4 Level 1)

The following diagram shows Sawt AI as a single system with its external actors and dependencies.

```mermaid
C4Context
    title System Context Diagram - Sawt AI Platform

    Person(developer, "Developer", "Integrates Sawt AI APIs into applications")
    Person(endUser, "End User", "Uses web console for voice generation")
    Person(enterpriseAdmin, "Enterprise Admin", "Manages workspace, billing, team access")
    Person(phoneCaller, "Phone Caller", "Interacts with AI agents via phone")

    System(sawtAI, "Sawt AI Platform", "Arabic-first Voice AI platform with multi-agent capabilities")

    System_Ext(stripe, "Stripe", "Payment processing and subscription management")
    System_Ext(twilio, "Twilio", "Phone call handling and SIP trunking")
    System_Ext(workos, "WorkOS", "Enterprise SSO and directory sync")
    System_Ext(openai, "OpenAI", "LLM provider for agent conversations")
    System_Ext(anthropic, "Anthropic", "LLM provider for agent reasoning")
    System_Ext(livekit, "LiveKit Cloud", "Real-time media infrastructure")
    System_Ext(cloudflare, "Cloudflare", "DNS, DDoS protection, edge caching")

    Rel(developer, sawtAI, "Uses REST API / SDKs", "HTTPS/JSON")
    Rel(endUser, sawtAI, "Uses Web Console", "HTTPS/WebSocket")
    Rel(enterpriseAdmin, sawtAI, "Manages workspace", "HTTPS")
    Rel(phoneCaller, sawtAI, "Makes phone calls", "PSTN/SIP")

    Rel(sawtAI, stripe, "Processes payments", "HTTPS/REST")
    Rel(sawtAI, twilio, "Handles phone calls", "HTTPS/REST, SIP")
    Rel(sawtAI, workos, "Enterprise auth", "HTTPS/OAuth2")
    Rel(sawtAI, openai, "LLM inference", "HTTPS/REST")
    Rel(sawtAI, anthropic, "LLM inference", "HTTPS/REST")
    Rel(sawtAI, livekit, "Real-time media", "WebRTC, HTTPS")
    Rel(sawtAI, cloudflare, "DNS & Edge", "DNS, HTTPS")

    UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### Context Description

| Actor/System | Interaction | Protocol | Data Exchanged |
|--------------|-------------|----------|----------------|
| **Developers** | API integration, SDK usage | REST, WebSocket | Audio data, API keys, metadata |
| **End Users** | Web console usage | HTTPS, WebSocket | Audio playback, real-time streaming |
| **Enterprise Admins** | Workspace management | HTTPS | User management, billing config |
| **Phone Callers** | Voice interactions | PSTN, SIP | Audio streams |
| **Stripe** | Billing & subscriptions | REST | Payment intents, invoices |
| **Twilio** | Telephony integration | REST, SIP | Call control, audio streams |
| **WorkOS** | Enterprise SSO | OAuth2/SAML | Identity, directory sync |
| **OpenAI/Anthropic** | LLM inference | REST | Text prompts, completions |
| **LiveKit** | Real-time media | WebRTC | Audio/video streams |

---

## 3. Container Diagram (C4 Level 2)

The following diagram shows the major containers (applications/data stores) that make up Sawt AI.

```mermaid
C4Container
    title Container Diagram - Sawt AI Platform

    Person(developer, "Developer", "API Consumer")
    Person(endUser, "End User", "Platform User")
    Person(enterpriseAdmin, "Enterprise Admin", "Workspace Manager")

    Container_Boundary(browser, "Client Layer") {
        Container(webConsole, "Web Console", "Next.js, React, Tailwind", "User interface for voice generation and management")
        Container(sdkJs, "JavaScript SDK", "TypeScript", "Client-side SDK for web apps")
        Container(sdkPython, "Python SDK", "Python", "Server-side SDK for Python apps")
    }

    Container_Boundary(gateway, "Edge Layer") {
        Container(cdn, "CDN", "CloudFront", "Static assets and audio file delivery")
        Container(apiGateway, "API Gateway", "Kong", "Rate limiting, auth, routing, transformation")
        Container(wsGateway, "WebSocket Gateway", "Custom/Go", "Real-time bidirectional communication")
    }

    Container_Boundary(controlPlane, "Control Plane") {
        Container(authService, "Auth Service", "Go/Fiber", "Authentication, authorization, API key management")
        Container(billingService, "Billing Service", "Go/Fiber", "Subscriptions, usage tracking, invoicing")
        Container(workspaceService, "Workspace Service", "Go/Fiber", "Multi-tenancy, team management")
        Container(apiKeyService, "API Key Service", "Go/Fiber", "Key generation, rotation, permissions")
        Container(webhookService, "Webhook Service", "Go/Fiber", "Event delivery to customer endpoints")
    }

    Container_Boundary(audioServices, "Audio Services (Data Plane)") {
        Container(ttsService, "TTS Service", "Python/FastAPI", "Text-to-speech generation")
        Container(sttService, "STT Service", "Python/FastAPI", "Speech-to-text transcription")
        Container(cloningService, "Voice Cloning", "Python/FastAPI", "Voice cloning and embedding extraction")
        Container(voiceDesignService, "Voice Design", "Python/FastAPI", "Voice creation from parameters")
        Container(dubbingService, "Dubbing Service", "Python/FastAPI", "Audio/video dubbing pipeline")
        Container(sfxService, "SFX Service", "Python/FastAPI", "Sound effects generation")
        Container(musicService, "Music Service", "Python/FastAPI", "Music generation")
        Container(alignmentService, "Alignment Service", "Python/FastAPI", "Audio-text alignment")
        Container(changerService, "Voice Changer", "Python/FastAPI", "Real-time voice modification")
        Container(isolatorService, "Isolator Service", "Python/FastAPI", "Audio source separation")
    }

    Container_Boundary(agentPlatform, "Agent Platform") {
        Container(agentBuilder, "Agent Builder", "Python/FastAPI", "Agent configuration and deployment")
        Container(agentRuntime, "Agent Runtime", "Python/Asyncio", "Real-time agent conversation handling")
        Container(knowledgeBase, "Knowledge Base", "Python/FastAPI", "RAG and document retrieval")
        Container(toolExecutor, "Tool Executor", "Python/FastAPI", "External tool and API execution")
        Container(meetingOrchestrator, "Meeting Orchestrator", "Go", "Multi-agent meeting room coordination")
        Container(vadService, "VAD Service", "Python", "Voice Activity Detection")
    }

    Container_Boundary(supportingServices, "Supporting Services") {
        Container(voiceLibrary, "Voice Library", "Go/Fiber", "Voice discovery and sharing")
        Container(jobScheduler, "Job Scheduler", "Go", "Async job management and queueing")
        Container(notificationService, "Notification Service", "Go", "Email, SMS, in-app notifications")
    }

    ContainerDb(postgres, "PostgreSQL", "PostgreSQL 15", "Relational data: users, workspaces, billing")
    ContainerDb(dynamodb, "DynamoDB", "AWS DynamoDB", "Session state, agent state, real-time data")
    ContainerDb(redis, "Redis", "Redis Cluster", "Caching, rate limiting, pub/sub")
    ContainerDb(opensearch, "OpenSearch", "OpenSearch", "Search: voices, logs, analytics")
    ContainerDb(s3, "S3", "AWS S3", "Object storage: audio files, models, backups")

    Container_Boundary(infrastructure, "Infrastructure") {
        Container(gpuCluster, "GPU Inference Cluster", "NVIDIA A100/H100", "Model inference workloads")
        Container(messageQueue, "Message Queue", "SQS/SNS", "Async job processing")
        Container(eventBus, "Event Bus", "EventBridge", "Cross-service event routing")
    }

    System_Ext(stripe, "Stripe", "Payment processing")
    System_Ext(twilio, "Twilio", "Phone integration")
    System_Ext(livekit, "LiveKit", "Real-time media")
    System_Ext(llmProviders, "LLM Providers", "OpenAI, Anthropic")

    %% Client connections
    Rel(endUser, webConsole, "Uses", "HTTPS")
    Rel(developer, sdkJs, "Uses", "HTTPS")
    Rel(developer, sdkPython, "Uses", "HTTPS")
    Rel(sdkJs, apiGateway, "API calls", "HTTPS/JSON")
    Rel(sdkPython, apiGateway, "API calls", "HTTPS/JSON")
    Rel(webConsole, cdn, "Loads assets", "HTTPS")
    Rel(webConsole, apiGateway, "API calls", "HTTPS/JSON")
    Rel(webConsole, wsGateway, "Real-time", "WebSocket")

    %% Gateway to services
    Rel(apiGateway, authService, "Routes", "HTTP/REST")
    Rel(apiGateway, billingService, "Routes", "HTTP/REST")
    Rel(apiGateway, workspaceService, "Routes", "HTTP/REST")
    Rel(apiGateway, ttsService, "Routes", "HTTP/REST")
    Rel(apiGateway, sttService, "Routes", "HTTP/REST")
    Rel(apiGateway, cloningService, "Routes", "HTTP/REST")
    Rel(apiGateway, voiceLibrary, "Routes", "HTTP/REST")

    %% Service dependencies
    Rel(authService, postgres, "Reads/Writes", "SQL")
    Rel(authService, redis, "Caches", "Redis Protocol")
    Rel(billingService, postgres, "Reads/Writes", "SQL")
    Rel(billingService, stripe, "Integrates", "HTTPS/REST")
    Rel(workspaceService, postgres, "Reads/Writes", "SQL")
    Rel(apiKeyService, postgres, "Reads/Writes", "SQL")
    Rel(apiKeyService, redis, "Caches", "Redis Protocol")

    %% Audio services
    Rel(ttsService, gpuCluster, "Inference", "gRPC")
    Rel(ttsService, s3, "Stores audio", "S3 API")
    Rel(ttsService, redis, "Caches", "Redis Protocol")
    Rel(sttService, gpuCluster, "Inference", "gRPC")
    Rel(cloningService, gpuCluster, "Training/Inference", "gRPC")
    Rel(cloningService, s3, "Stores models", "S3 API")
    Rel(dubbingService, sttService, "Uses", "HTTP/REST")
    Rel(dubbingService, ttsService, "Uses", "HTTP/REST")
    Rel(dubbingService, alignmentService, "Uses", "HTTP/REST")
    Rel(dubbingService, jobScheduler, "Queues jobs", "SQS")

    %% Agent platform
    Rel(agentRuntime, sttService, "Uses", "HTTP/REST")
    Rel(agentRuntime, ttsService, "Uses", "HTTP/REST")
    Rel(agentRuntime, llmProviders, "Calls", "HTTPS/REST")
    Rel(agentRuntime, toolExecutor, "Uses", "HTTP/REST")
    Rel(agentRuntime, knowledgeBase, "Uses", "HTTP/REST")
    Rel(agentRuntime, dynamodb, "Stores state", "DynamoDB API")
    Rel(agentRuntime, livekit, "Media", "WebRTC")
    Rel(meetingOrchestrator, agentRuntime, "Coordinates", "HTTP/REST")
    Rel(meetingOrchestrator, dynamodb, "Stores state", "DynamoDB API")
    Rel(vadService, agentRuntime, "Triggers", "Internal")

    %% Supporting services
    Rel(voiceLibrary, postgres, "Reads/Writes", "SQL")
    Rel(voiceLibrary, opensearch, "Searches", "HTTP/REST")
    Rel(jobScheduler, messageQueue, "Publishes", "SQS")
    Rel(webhookService, postgres, "Reads events", "SQL")
    Rel(webhookService, messageQueue, "Consumes", "SQS")

    %% Infrastructure connections
    Rel(audioServices, eventBus, "Publishes", "EventBridge")
    Rel(controlPlane, eventBus, "Consumes", "EventBridge")

    UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="2")
```

---

## 4. Layered Architecture

The platform follows a 7-layer architecture pattern, enabling clear separation of concerns and independent evolution of each layer.

```mermaid
flowchart TB
    subgraph L6["Layer 6: Client Applications"]
        direction TB
        WEB["Web Console<br/>Next.js + React"]
        MOBILE["Mobile Apps<br/>React Native"]
        CLI["CLI Tool<br/>Go"]
    end

    subgraph L5["Layer 5: SDKs & Developer Tools"]
        direction TB
        SDK_JS["JavaScript SDK<br/>TypeScript"]
        SDK_PY["Python SDK<br/>Python"]
        SDK_GO["Go SDK<br/>Go"]
        POSTMAN["Postman Collection"]
        DOCS["API Documentation<br/>OpenAPI/Swagger"]
    end

    subgraph L4["Layer 4: Application Services"]
        direction TB
        TTS["TTS Service"]
        STT["STT Service"]
        CLONE["Voice Cloning"]
        DUB["Dubbing Service"]
        SFX["SFX Service"]
        MUSIC["Music Service"]
        AGENT["Agent Runtime"]
        MEETING["Meeting Orchestrator"]
        VLIB["Voice Library"]
    end

    subgraph L3["Layer 3: Core Platform Services"]
        direction TB
        AUTH["Authentication<br/>JWT/OAuth2"]
        BILLING["Billing & Usage"]
        WORKSPACE["Workspace Management"]
        APIKEY["API Key Management"]
        WEBHOOK["Webhook Delivery"]
        NOTIF["Notifications"]
    end

    subgraph L2["Layer 2: Control Plane"]
        direction TB
        GATEWAY["API Gateway<br/>Kong"]
        WSGATEWAY["WebSocket Gateway"]
        ROUTER["Service Router"]
        RATELIMIT["Rate Limiter"]
        CIRCUIT["Circuit Breaker"]
    end

    subgraph L1["Layer 1: Data Plane / Infrastructure"]
        direction TB
        GPU["GPU Inference Cluster"]
        CPU["CPU Compute Cluster"]
        CACHE["Redis Cache"]
        QUEUE["Message Queue<br/>SQS"]
        EVENTS["Event Bus<br/>EventBridge"]
        STORAGE["Object Storage<br/>S3"]
        SEARCH["Search<br/>OpenSearch"]
    end

    subgraph L0["Layer 0: Foundation Models"]
        direction TB
        MODEL_TTS["TTS Models<br/>Arabic-optimized"]
        MODEL_STT["STT Models<br/>Whisper-based"]
        MODEL_CLONE["Voice Cloning<br/>Embedding Models"]
        MODEL_MUSIC["Music Gen<br/>AudioLDM"]
        MODEL_SFX["SFX Gen<br/>Specialized"]
        MODEL_ALIGN["Alignment<br/>Forced Aligner"]
        MODEL_ISOLATE["Isolation<br/>Demucs"]
    end

    L6 --> L5
    L5 --> L4
    L4 --> L3
    L3 --> L2
    L2 --> L1
    L1 --> L0

    L4 -.->|"Direct for performance"| L1
    L3 -.->|"Cache access"| CACHE
```

### Layer Responsibilities

| Layer | Name | Responsibility | Scaling Strategy |
|-------|------|----------------|------------------|
| **L6** | Client Applications | User-facing interfaces, real-time audio playback, visualization | CDN for static assets |
| **L5** | SDKs & Developer Tools | Developer experience, language bindings, code examples | Versioned releases |
| **L4** | Application Services | Core audio capabilities, agent logic, business workflows | Horizontal pod autoscaling |
| **L3** | Core Platform Services | Multi-tenancy, billing, access control, integrations | Fixed replicas, stateless |
| **L2** | Control Plane | Request routing, authentication, rate limiting, resilience | Fixed replicas, edge caching |
| **L1** | Data Plane | Compute, storage, caching, messaging | Auto-scaling groups |
| **L0** | Foundation Models | Inference workloads, model serving | GPU cluster autoscaling |

---

## 5. Key Data Flows

### 5.1 TTS Request Flow (REST)

Standard synchronous TTS request for pre-recorded audio generation.

```mermaid
sequenceDiagram
    autonumber
    participant Client as Client/SDK
    participant CDN as CloudFront CDN
    participant GW as API Gateway (Kong)
    participant Auth as Auth Service
    participant RL as Rate Limiter (Redis)
    participant TTS as TTS Service
    participant GPU as GPU Inference Cluster
    participant S3 as S3 Storage
    participant DB as PostgreSQL

    Client->>GW: POST /v1/tts/generate<br/>{text, voice_id, settings}
    GW->>Auth: Validate API Key
    Auth->>Redis: Check key validity
    Redis-->>Auth: Valid
    Auth-->>GW: Authenticated (workspace_id)
    
    GW->>RL: Check rate limit
    RL->>Redis: INCR rate counter
    Redis-->>RL: Count (within limit)
    RL-->>GW: Allowed
    
    GW->>TTS: Forward request
    TTS->>DB: Log request start
    TTS->>GPU: gRPC: generate_speech<br/>{text, voice_embedding}
    GPU-->>TTS: Return audio buffer (PCM)
    
    TTS->>TTS: Encode to MP3/OGG
    TTS->>S3: Upload audio file
    S3-->>TTS: File URL
    TTS->>DB: Log request complete<br/>Store metadata
    
    TTS-->>GW: {audio_url, duration, chars}
    GW-->>Client: 200 OK + JSON
    
    Note over Client,S3: Audio file served via CDN for subsequent requests
```

### 5.2 TTS Streaming Flow (WebSocket)

Real-time streaming TTS for low-latency applications.

```mermaid
sequenceDiagram
    autonumber
    participant Client as Client (WebSocket)
    participant WSGW as WebSocket Gateway
    participant Auth as Auth Service
    participant TTS as TTS Service
    participant GPU as GPU Inference Cluster
    participant LiveKit as LiveKit (optional)

    Client->>WSGW: WebSocket CONNECT<br/>Authorization: Bearer {token}
    WSGW->>Auth: Validate token
    Auth-->>WSGW: Valid (workspace_id)
    WSGW-->>Client: Connection established
    
    loop Streaming Session
        Client->>WSGW: SEND {text_chunk, voice_id}
        WSGW->>TTS: Forward chunk
        TTS->>GPU: gRPC streaming: generate_chunk<br/>{text_chunk}
        GPU-->>TTS: Audio chunk (stream)
        TTS-->>WSGW: Audio chunk (binary)
        WSGW-->>Client: Binary audio data
    end
    
    Client->>WSGW: CLOSE
    WSGW->>TTS: End session
    TTS->>TTS: Cleanup resources
    WSGW-->>Client: Connection closed
    
    Note over Client,GPU: Typical latency: 200-500ms first chunk
```

### 5.3 Agent Conversation Flow

Single AI agent conversation handling for phone or web interactions.

```mermaid
sequenceDiagram
    autonumber
    participant User as User (Phone/Web)
    participant Twilio as Twilio / LiveKit
    participant VAD as VAD Service
    participant STT as STT Service
    participant Agent as Agent Runtime
    participant LLM as LLM Provider
    participant Tools as Tool Executor
    participant TTS as TTS Service
    participant KB as Knowledge Base

    User->>Twilio: Speak
    Twilio->>VAD: Audio stream
    VAD->>VAD: Detect speech end
    VAD->>STT: Audio segment
    
    STT->>STT: Transcribe (Arabic)
    STT-->>Agent: {transcript, confidence}
    
    Agent->>Agent: Context assembly<br/>(history + system prompt)
    Agent->>KB: Retrieve relevant docs<br/>{query: transcript}
    KB-->>Agent: {context_chunks}
    
    Agent->>LLM: Completion request<br/>{prompt + context + tools}
    LLM-->>Agent: {response, tool_calls?}
    
    alt Tool Execution Required
        Agent->>Tools: Execute tool<br/>{function, params}
        Tools-->>Agent: {tool_result}
        Agent->>LLM: Completion with result
        LLM-->>Agent: {final_response}
    end
    
    Agent->>TTS: Generate speech<br/>{text, voice_id}
    TTS-->>Agent: Audio buffer
    Agent->>Twilio: Stream audio
    Twilio->>User: Play response
    
    Note over User,KB: Full round-trip: 1-3 seconds
```

### 5.4 Multi-Agent Meeting Room Flow

Unique Sawt AI feature: Multiple AI agents discussing topics in real-time.

```mermaid
sequenceDiagram
    autonumber
    participant User as User/Moderator
    participant LiveKit as LiveKit Room
    participant Orchestrator as Meeting Orchestrator
    participant Agent1 as Agent 1 (Expert)
    participant Agent2 as Agent 2 (Expert)
    participant Agent3 as Agent 3 (Expert)
    participant STT as STT Service
    participant LLM as LLM Provider
    participant TTS as TTS Service
    participant DB as DynamoDB (State)

    User->>LiveKit: Join meeting room
    LiveKit->>Orchestrator: User joined event
    
    Orchestrator->>DB: Create meeting session
    Orchestrator->>Agent1: Initialize (topic: AI Ethics)
    Orchestrator->>Agent2: Initialize (topic: AI Ethics)
    Orchestrator->>Agent3: Initialize (topic: AI Ethics)
    
    Agent1-->>Orchestrator: Ready
    Agent2-->>Orchestrator: Ready
    Agent3-->>Orchestrator: Ready
    Orchestrator-->>User: Meeting started
    
    User->>LiveKit: Speak: "Discuss AI regulation"
    LiveKit->>STT: Audio stream
    STT->>Orchestrator: {transcript: "Discuss AI regulation"}
    
    Orchestrator->>Agent1: Process input<br/>{transcript, speaker: User}
    Agent1->>LLM: Generate response
    LLM-->>Agent1: {response_text}
    Agent1->>TTS: Convert to speech
    TTS-->>Agent1: Audio
    Agent1->>LiveKit: Stream audio
    LiveKit->>User: Hear Agent 1
    
    Orchestrator->>Agent2: Process input<br/>{transcript, speaker: Agent1}
    Agent2->>LLM: Generate response (rebuttal)
    LLM-->>Agent2: {response_text}
    Agent2->>TTS: Convert to speech
    TTS-->>Agent2: Audio
    Agent2->>LiveKit: Stream audio
    LiveKit->>User: Hear Agent 2
    
    Orchestrator->>Agent3: Process input<br/>{transcript, speaker: Agent2}
    Agent3->>LLM: Generate response
    LLM-->>Agent3: {response_text}
    Agent3->>TTS: Convert to speech
    TTS-->>Agent3: Audio
    Agent3->>LiveKit: Stream audio
    LiveKit->>User: Hear Agent 3
    
    User->>LiveKit: Speak: "Agent 2, elaborate"
    LiveKit->>Orchestrator: {transcript, target: Agent2}
    Orchestrator->>Agent2: Direct question
    Agent2->>LLM: Detailed response
    LLM-->>Agent2: {response_text}
    Agent2->>TTS: Convert to speech
    TTS-->>Agent2: Audio
    Agent2->>LiveKit: Stream audio
    
    User->>LiveKit: Leave room
    LiveKit->>Orchestrator: User left
    Orchestrator->>Agent1: Terminate
    Orchestrator->>Agent2: Terminate
    Orchestrator->>Agent3: Terminate
    Orchestrator->>DB: Archive session
    Orchestrator->>DB: Update usage metrics
```

### 5.5 Dubbing Pipeline Flow

End-to-end dubbing workflow for video content.

```mermaid
sequenceDiagram
    autonumber
    participant Client as Client
    participant GW as API Gateway
    participant Dubbing as Dubbing Service
    participant Queue as SQS Queue
    participant Worker as Dubbing Worker
    participant Extract as Audio Extractor
    participant STT as STT Service
    participant Translate as Translation Service
    participant TTS as TTS Service
    participant Align as Alignment Service
    participant Mix as Audio Mixer
    participant S3 as S3 Storage
    participant DB as PostgreSQL

    Client->>GW: POST /v1/dubbing<br/>{video_url, target_lang, voice_id}
    GW->>Dubbing: Forward request
    Dubbing->>DB: Create job record
    Dubbing->>S3: Download source video
    S3-->>Dubbing: Video file
    Dubbing->>Queue: Enqueue job
    Dubbing-->>Client: {job_id, status: queued}
    
    Queue->>Worker: Pick up job
    Worker->>DB: Update status: processing
    
    Worker->>Extract: Extract audio track
    Extract-->>Worker: Audio file
    
    Worker->>STT: Transcribe audio<br/>{audio, language: auto-detect}
    STT-->>Worker: {transcript, word_timings}
    
    Worker->>Translate: Translate text<br/>{text, target: ar}
    Translate-->>Worker: {translated_text}
    
    loop For each segment
        Worker->>TTS: Generate speech<br/>{text_segment, voice_id}
        TTS-->>Worker: Audio segment
    end
    
    Worker->>Align: Align new audio<br/>{new_audio, original_timings}
    Align-->>Worker: {aligned_audio}
    
    Worker->>Mix: Mix audio + video<br/>{video, new_audio}
    Mix-->>Worker: Dubbed video
    
    Worker->>S3: Upload result
    S3-->>Worker: URL
    Worker->>DB: Update status: complete<br/>Store result URL
    
    Note over Client: Polling or Webhook
    Client->>GW: GET /v1/dubbing/{job_id}
    GW->>Dubbing: Check status
    Dubbing->>DB: Query job
    DB-->>Dubbing: Job details
    Dubbing-->>GW: {status: complete, url}
    GW-->>Client: 200 OK + result
```

### 5.6 Voice Cloning Flow

Voice cloning workflow supporting both instant and professional modes.

```mermaid
sequenceDiagram
    autonumber
    participant Client as Client
    participant GW as API Gateway
    participant Clone as Voice Cloning Service
    participant Validator as Sample Validator
    participant Embed as Embedding Extractor
    participant Queue as Training Queue
    participant Trainer as Model Trainer
    participant S3 as S3 Storage
    participant DB as PostgreSQL
    participant GPU as GPU Cluster

    Client->>GW: POST /v1/voices/clone<br/>{name, samples[], mode: instant}
    GW->>Clone: Forward request
    
    Clone->>S3: Upload samples
    S3-->>Clone: Sample URLs
    
    Clone->>DB: Create voice record<br/>status: validating
    
    Clone->>Validator: Validate samples<br/>{sample_urls}
    Validator->>Validator: Check quality<br/>(duration, clarity, noise)
    Validator->>Validator: Verify speaker consistency
    Validator-->>Clone: {valid: true, quality_score}
    
    alt Instant Mode
        Clone->>Embed: Extract embedding<br/>{samples}
        Embed->>GPU: Run inference
        GPU-->>Embed: Voice embedding vector
        Embed-->>Clone: {embedding}
        Clone->>S3: Store embedding
        Clone->>DB: Update status: ready
        Clone-->>Client: {voice_id, status: ready}
        
    else Professional Mode
        Clone->>DB: Update status: training_queued
        Clone->>Queue: Enqueue training job<br/>{voice_id, samples}
        Clone-->>Client: {voice_id, status: training_queued}
        
        Queue->>Trainer: Pick up job
        Trainer->>DB: Update status: training
        
        loop Training iterations
            Trainer->>GPU: Fine-tune model<br/>{base_model, samples}
            GPU-->>Trainer: Checkpoint
        end
        
        Trainer->>S3: Store fine-tuned model
        Trainer->>DB: Update status: ready
        
        Note over Client: Webhook notification
    end
    
    Client->>GW: GET /v1/voices/{voice_id}
    GW->>Clone: Get voice details
    Clone->>DB: Query voice
    DB-->>Clone: Voice record
    Clone-->>GW: {voice_id, status, settings}
    GW-->>Client: 200 OK
```

---

## 6. Component Interaction Matrix

The following matrix shows which components communicate with each other and the protocol used.

| Source \ Destination | API GW | Auth | Billing | Workspace | TTS | STT | Cloning | Agent Runtime | Meeting Orch | GPU Cluster | PostgreSQL | DynamoDB | Redis | S3 | SQS |
|---------------------|--------|------|---------|-----------|-----|-----|---------|---------------|--------------|-------------|------------|----------|-------|-----|-----|
| **API Gateway** | - | HTTP | HTTP | HTTP | HTTP | HTTP | HTTP | HTTP | HTTP | - | - | - | Redis | - | - |
| **Auth Service** | HTTP | - | - | HTTP | - | - | - | - | - | - | SQL | - | Redis | - | - |
| **Billing Service** | HTTP | HTTP | - | HTTP | - | - | - | - | - | - | SQL | - | - | - | - |
| **Workspace Service** | HTTP | HTTP | - | - | - | - | - | - | - | - | SQL | - | - | - | - |
| **TTS Service** | HTTP | - | - | - | - | - | - | HTTP | - | gRPC | SQL | - | Redis | S3 | - |
| **STT Service** | HTTP | - | - | - | - | - | - | HTTP | - | gRPC | SQL | - | - | S3 | - |
| **Cloning Service** | HTTP | - | - | - | - | - | - | - | - | gRPC | SQL | - | - | S3 | SQS |
| **Agent Runtime** | HTTP | HTTP | - | - | HTTP | HTTP | - | - | HTTP | - | - | DDB | Redis | - | - |
| **Meeting Orchestrator** | HTTP | - | - | - | - | - | - | HTTP | - | - | - | DDB | Redis | - | SQS |
| **Dubbing Service** | HTTP | - | - | - | HTTP | HTTP | - | - | - | - | SQL | - | - | S3 | SQS |
| **Voice Library** | HTTP | - | - | - | - | - | HTTP | - | - | - | SQL | - | - | S3 | - |
| **Webhook Service** | HTTP | - | - | - | - | - | - | - | - | - | SQL | - | - | - | SQS |
| **Job Scheduler** | - | - | - | - | - | - | - | - | - | - | SQL | - | Redis | S3 | SQS |

**Legend:**
- HTTP: REST/HTTP API
- SQL: PostgreSQL connection
- DDB: DynamoDB API
- Redis: Redis protocol
- S3: S3 API
- SQS: SQS message queue
- gRPC: gRPC protocol

---

## 7. Technology Stack Map

| Component | Technology | Justification |
|-----------|------------|---------------|
| **Web Console** | Next.js 14, React 18, Tailwind CSS, TypeScript | SSR for SEO, excellent DX, component ecosystem |
| **JavaScript SDK** | TypeScript, Axios, WebSocket API | Type safety, wide compatibility |
| **Python SDK** | Python 3.11+, httpx, websockets | Python ecosystem standard |
| **API Gateway** | Kong Gateway (OSS) | Plugin ecosystem, rate limiting, auth |
| **WebSocket Gateway** | Go + Gorilla WebSocket | High concurrency, low latency |
| **Control Plane Services** | Go + Fiber | Performance, type safety, concurrency |
| **Audio Services** | Python + FastAPI | ML ecosystem, async support |
| **Agent Runtime** | Python + Asyncio + LangChain | LLM integration, async I/O |
| **Meeting Orchestrator** | Go | High concurrency, state management |
| **GPU Inference** | Triton Inference Server + Python | Model serving optimization |
| **Relational Database** | PostgreSQL 15 | ACID compliance, JSON support |
| **Session Store** | DynamoDB | Single-digit ms latency, TTL support |
| **Cache** | Redis Cluster | Pub/sub, rate limiting, sessions |
| **Search** | OpenSearch | Full-text search, aggregations |
| **Object Storage** | AWS S3 | Durability, CDN integration |
| **Message Queue** | AWS SQS | Managed, reliable, dead-letter queues |
| **Event Bus** | AWS EventBridge | Schema registry, event routing |
| **Container Orchestration** | AWS EKS | Managed Kubernetes, GPU support |
| **Service Mesh** | AWS App Mesh / Istio | mTLS, traffic management |
| **Observability** | Datadog / Grafana Stack | APM, logs, metrics, traces |
| **CI/CD** | GitHub Actions + ArgoCD | GitOps, progressive delivery |
| **IaC** | Terraform + Pulumi | Infrastructure versioning |
| **Real-time Media** | LiveKit Cloud | WebRTC expertise, global SFUs |
| **Phone Integration** | Twilio | Global telephony coverage |
| **Billing** | Stripe | Subscription management, invoicing |
| **Enterprise Auth** | WorkOS | SSO, SCIM, audit logs |

---

## 8. Deployment Architecture

### 8.1 AWS Regional Architecture

```mermaid
flowchart TB
    subgraph Global["Global Edge"]
        CF["CloudFront CDN<br/>Edge Locations"]
        R53["Route 53<br/>DNS + Health Checks"]
        WAF["AWS WAF<br/>DDoS Protection"]
    end

    subgraph Region["AWS Region: me-south-1 (Bahrain)"]
        direction TB
        
        subgraph VPC["VPC: 10.0.0.0/16"]
            direction TB
            
            subgraph Public["Public Subnets"]
                ALB["Application Load Balancer"]
                NLB["Network Load Balancer<br/>WebSocket"]
                NAT["NAT Gateway"]
            end
            
            subgraph PrivateCP["Private Subnets: Control Plane"]
                CP_PODS["Control Plane Pods<br/>Auth, Billing, Workspace"]
            end
            
            subgraph PrivateAudio["Private Subnets: Audio Services"]
                AUDIO_PODS["Audio Service Pods<br/>TTS, STT, Cloning"]
            end
            
            subgraph PrivateAgent["Private Subnets: Agent Platform"]
                AGENT_PODS["Agent Pods<br/>Runtime, Orchestrator"]
            end
            
            subgraph PrivateGPU["Private Subnets: GPU Nodes"]
                GPU_PODS["GPU Pods<br/>Inference Servers"]
            end
            
            subgraph PrivateData["Private Subnets: Data Layer"]
                RDS["RDS PostgreSQL<br/>Multi-AZ"]
                REDIS["ElastiCache Redis<br/>Cluster Mode"]
                OPENSEARCH["OpenSearch<br/>Domain"]
            end
        end
        
        subgraph EKS["EKS Cluster"]
            CP_NS["Namespace: control-plane"]
            AUDIO_NS["Namespace: audio-services"]
            AGENT_NS["Namespace: agents"]
            INFRA_NS["Namespace: infra"]
            GPU_NS["Namespace: gpu-workloads"]
        end
        
        subgraph Managed["Managed Services"]
            DDB["DynamoDB<br/>Regional Tables"]
            S3["S3<br/>Audio Storage"]
            SQS["SQS<br/>Job Queues"]
            EB["EventBridge<br/>Event Bus"]
        end
    end
    
    CF --> ALB
    CF --> S3
    R53 --> CF
    WAF --> ALB
    
    ALB --> CP_PODS
    ALB --> AUDIO_PODS
    NLB --> AGENT_PODS
    
    CP_PODS --> RDS
    CP_PODS --> REDIS
    AUDIO_PODS --> RDS
    AUDIO_PODS --> REDIS
    AUDIO_PODS --> S3
    AUDIO_PODS --> GPU_PODS
    
    AGENT_PODS --> DDB
    AGENT_PODS --> REDIS
    AGENT_PODS --> SQS
    
    GPU_PODS --> S3
    
    CP_NS --> CP_PODS
    AUDIO_NS --> AUDIO_PODS
    AGENT_NS --> AGENT_PODS
    GPU_NS --> GPU_PODS
```

### 8.2 EKS Cluster Structure

```mermaid
flowchart TB
    subgraph EKS["EKS Cluster: sawt-ai-production"]
        direction TB
        
        subgraph ControlPlaneNS["Namespace: control-plane"]
            AUTH["auth-service<br/>Replicas: 3"]
            BILLING["billing-service<br/>Replicas: 2"]
            WORKSPACE["workspace-service<br/>Replicas: 2"]
            APIKEY["apikey-service<br/>Replicas: 3"]
            WEBHOOK["webhook-service<br/>Replicas: 2"]
        end
        
        subgraph AudioNS["Namespace: audio-services"]
            TTS["tts-service<br/>HPA: 3-20"]
            STT["stt-service<br/>HPA: 3-15"]
            CLONE["cloning-service<br/>HPA: 2-10"]
            DUB["dubbing-service<br/>HPA: 2-8"]
            SFX["sfx-service<br/>HPA: 2-8"]
            MUSIC["music-service<br/>HPA: 2-6"]
        end
        
        subgraph AgentNS["Namespace: agents"]
            RUNTIME["agent-runtime<br/>HPA: 5-50"]
            ORCH["meeting-orchestrator<br/>Replicas: 3"]
            BUILDER["agent-builder<br/>Replicas: 2"]
            VAD["vad-service<br/>HPA: 3-15"]
        end
        
        subgraph InfraNS["Namespace: infra"]
            KONG["kong-gateway<br/>Replicas: 3"]
            WS["websocket-gateway<br/>HPA: 3-20"]
            SCHEDULER["job-scheduler<br/>Replicas: 2"]
        end
        
        subgraph GPUNS["Namespace: gpu-workloads"]
            TTS_GPU["tts-inference<br/>GPU: A100"]
            STT_GPU["stt-inference<br/>GPU: A100"]
            CLONE_GPU["clone-inference<br/>GPU: A100"]
            MUSIC_GPU["music-inference<br/>GPU: A100"]
        end
        
        subgraph ObservabilityNS["Namespace: observability"]
            DD["datadog-agent<br/>DaemonSet"]
            PROM["prometheus<br/>Replicas: 2"]
            GRAFANA["grafana<br/>Replicas: 2"]
        end
    end
    
    KONG --> AUTH
    KONG --> BILLING
    KONG --> TTS
    KONG --> STT
    
    WS --> RUNTIME
    WS --> ORCH
    
    TTS --> TTS_GPU
    STT --> STT_GPU
    CLONE --> CLONE_GPU
    MUSIC --> MUSIC_GPU
    
    RUNTIME --> ORCH
    ORCH --> RUNTIME
```

### 8.3 Node Group Configuration

| Node Group | Instance Type | Count | Purpose | Taints/Tolerations |
|------------|--------------|-------|---------|-------------------|
| **Control Plane** | m6i.xlarge | 3 | Auth, billing, workspace | None |
| **Audio Services** | m6i.2xlarge | 5-20 | TTS, STT API services | None |
| **Agent Runtime** | m6i.2xlarge | 5-50 | Agent conversations | None |
| **GPU Inference** | p4d.24xlarge | 2-10 | Model inference | nvidia.com/gpu:Yes |
| **GPU Training** | p4d.24xlarge | 0-5 | Voice cloning training | training:Yes |
| **System** | m6i.large | 3 | Monitoring, logging | CriticalAddonsOnly |

---

## 9. Service Communication Patterns

### 9.1 Synchronous Communication

```mermaid
flowchart LR
    subgraph Sync["Synchronous Patterns"]
        direction TB
        
        subgraph REST["REST API (External)"]
            Client["Client"]
            Kong["Kong Gateway"]
            Service["Service"]
            Client -->|"HTTPS + API Key"| Kong
            Kong -->|"HTTP + JWT"| Service
        end
        
        subgraph InternalREST["REST (Internal)"]
            S1["Service A"]
            S2["Service B"]
            S1 -->|"HTTP + mTLS"| S2
        end
        
        subgraph gRPC["gRPC (High Performance)"]
            Audio["Audio Service"]
            GPU["GPU Inference"]
            Audio -->|"gRPC + protobuf"| GPU
        end
    end
```

**Pattern Details:**

| Pattern | Use Case | Protocol | Timeout | Retry |
|---------|----------|----------|---------|-------|
| **REST External** | Client API calls | HTTPS/JSON | 30s | No |
| **REST Internal** | Service-to-service | HTTP/JSON | 10s | Yes (3x) |
| **gRPC** | Inference calls | HTTP/2 + protobuf | 60s | Yes (2x) |

### 9.2 Asynchronous Communication

```mermaid
flowchart LR
    subgraph Async["Asynchronous Patterns"]
        direction TB
        
        subgraph Events["Event-Driven"]
            Producer["Event Producer"]
            EB["EventBridge"]
            C1["Consumer 1"]
            C2["Consumer 2"]
            Producer -->|"Domain Event"| EB
            EB --> C1
            EB --> C2
        end
        
        subgraph Queue["Queue-Based"]
            Producer2["Job Producer"]
            SQS["SQS Queue"]
            Worker["Worker Pool"]
            DLQ["Dead Letter Queue"]
            Producer2 -->|"Job Message"| SQS
            SQS --> Worker
            SQS -.->|"Failed x3"| DLQ
        end
        
        subgraph Webhooks["Webhooks"]
            Service["Service"]
            WebhookS["Webhook Service"]
            Customer["Customer Endpoint"]
            Service -->|"Webhook Event"| WebhookS
            WebhookS -->|"HTTPS POST"| Customer
        end
    end
```

**Pattern Details:**

| Pattern | Use Case | Technology | Durability |
|---------|----------|------------|------------|
| **Events** | Cross-service notifications | EventBridge | 24 hours |
| **Queues** | Job processing | SQS | 14 days |
| **Webhooks** | Customer notifications | HTTPS | At-least-once |

### 9.3 Real-Time Communication

```mermaid
flowchart LR
    subgraph Realtime["Real-Time Patterns"]
        direction TB
        
        subgraph WebSocket["WebSocket (Client)"]
            Client["Browser/App"]
            WSGW["WS Gateway"]
            TTSS["TTS Service"]
            Client <-->|"WSS Binary"| WSGW
            WSGW <-->|"Internal WS"| TTSS
        end
        
        subgraph gRPCStream["gRPC Streaming"]
            Audio["Audio Service"]
            GPU["GPU Cluster"]
            Audio <-->|"Bidirectional Stream"| GPU
        end
        
        subgraph WebRTC["WebRTC (Agents)"]
            User["User"]
            LiveKit["LiveKit SFU"]
            Agent["Agent Runtime"]
            User <-->|"UDP/SRTP"| LiveKit
            LiveKit <-->|"Media Bridge"| Agent
        end
    end
```

**Pattern Details:**

| Pattern | Use Case | Latency Target | Protocol |
|---------|----------|----------------|----------|
| **WebSocket** | TTS streaming | <500ms | WSS |
| **gRPC Streaming** | Model inference | <100ms | HTTP/2 |
| **WebRTC** | Agent conversations | <200ms | UDP/SRTP |

---

## 10. Cross-Cutting Concerns Summary

Cross-cutting concerns are documented in detail in separate architecture documents. This section provides a summary.

### 10.1 Observability Architecture

```mermaid
flowchart TB
    subgraph Observability["Observability Stack"]
        direction TB
        
        subgraph Sources["Data Sources"]
            APP["Application Logs"]
            METRICS["Prometheus Metrics"]
            TRACES["OpenTelemetry Traces"]
            INFRA["Infrastructure Metrics"]
        end
        
        subgraph Collection["Collection"]
            DD_AGENT["Datadog Agent"]
            OTEL_COL["OpenTelemetry Collector"]
            PROM["Prometheus"]
        end
        
        subgraph Storage["Storage"]
            DD_LOGS["Datadog Logs"]
            DD_APM["Datadog APM"]
            DD_METRICS["Datadog Metrics"]
            TSDB["Prometheus TSDB"]
        end
        
        subgraph Visualization["Visualization"]
            DD_DASH["Datadog Dashboards"]
            GRAFANA["Grafana"]
            ALERTS["Alert Manager"]
        end
        
        Sources --> Collection
        Collection --> Storage
        Storage --> Visualization
    end
```

**Key Metrics:**
- API latency (p50, p95, p99)
- GPU utilization
- WebSocket connection count
- Agent conversation duration
- Audio generation throughput

### 10.2 Security Architecture

| Layer | Security Control | Implementation |
|-------|-----------------|----------------|
| **Edge** | DDoS Protection | Cloudflare + AWS Shield |
| **Edge** | WAF Rules | AWS WAF (SQLi, XSS) |
| **Gateway** | Rate Limiting | Kong (per API key) |
| **Gateway** | Authentication | JWT validation |
| **Service** | Authorization | RBAC (workspace-scoped) |
| **Service** | mTLS | Service mesh (Istio) |
| **Data** | Encryption at Rest | AES-256 (RDS, S3) |
| **Data** | Encryption in Transit | TLS 1.3 |

### 10.3 CI/CD Pipeline

```mermaid
flowchart LR
    subgraph CICD["CI/CD Pipeline"]
        direction LR
        
        DEV["Developer"]
        PR["Pull Request"]
        BUILD["Build & Test"]
        SCAN["Security Scan"]
        STAGE["Staging Deploy"]
        PROD["Production Deploy"]
        
        DEV -->|"git push"| PR
        PR -->|"CI Trigger"| BUILD
        BUILD -->|"Pass"| SCAN
        SCAN -->|"Pass"| STAGE
        STAGE -->|"Manual Gate"| PROD
    end
```

### 10.4 Arabic-Specific Considerations

| Aspect | Consideration | Implementation |
|--------|--------------|----------------|
| **Text Direction** | RTL support | All UIs support RTL |
| **Diacritics** | Tashkeel handling | Models trained with/without |
| **Dialects** | Regional variants | Model fine-tuning per dialect |
| **Fonts** | Arabic typography | Noto Sans Arabic, custom |
| **Encoding** | UTF-8 preservation | All text processing |

---

## 11. Scalability Strategy

### 11.1 Horizontal Scaling

```mermaid
flowchart TB
    subgraph Scaling["Auto-Scaling Strategy"]
        direction TB
        
        subgraph Stateless["Stateless Services"]
            HPA["Horizontal Pod Autoscaler"]
            METRICS["CPU/Memory/RPS Metrics"]
            PODS["Pod Replicas"]
            HPA -->|"Scale based on"| METRICS
            HPA -->|"Adjust"| PODS
        end
        
        subgraph GPU["GPU Workloads"]
            CA["Cluster Autoscaler"]
            GPU_NODES["GPU Node Group"]
            QUEUE_DEPTH["Request Queue Depth"]
            CA -->|"Scale on"| QUEUE_DEPTH
            CA -->|"Add nodes"| GPU_NODES
        end
        
        subgraph WebSocket["WebSocket Connections"]
            LB["Load Balancer"]
            WS_PODS["WebSocket Pods"]
            CONN_COUNT["Connection Count"]
            LB -->|"Distribute"| WS_PODS
            WS_PODS -->|"Report"| CONN_COUNT
        end
    end
```

### 11.2 Scaling Parameters

| Service | Min Replicas | Max Replicas | Scale Metric | Scale Threshold |
|---------|--------------|--------------|--------------|-----------------|
| API Gateway | 3 | 10 | RPS | 1000/sec |
| TTS Service | 3 | 20 | CPU | 70% |
| STT Service | 3 | 15 | Request Latency | p95 > 500ms |
| Agent Runtime | 5 | 50 | Active Connections | 1000/pod |
| GPU Inference | 2 | 10 | Queue Depth | 50 requests |
| WebSocket GW | 3 | 20 | Connections | 5000/pod |

### 11.3 Caching Strategy

```mermaid
flowchart LR
    subgraph Caching["Caching Layers"]
        direction TB
        
        CDN["CloudFront CDN<br/>Audio Files<br/>TTL: 1 year"]
        REDIS["Redis Cluster<br/>API Keys, Sessions<br/>TTL: 1 hour"]
        LOCAL["Local Cache<br/>Voice Embeddings<br/>TTL: 5 min"]
        
        Client -->|"Static Assets"| CDN
        Service -->|"Auth Check"| REDIS
        TTS -->|"Embedding"| LOCAL
    end
```

### 11.4 Database Scaling

| Database | Scaling Approach | Read Replicas | Sharding |
|----------|-----------------|---------------|----------|
| PostgreSQL | Vertical + Read Replicas | 2 | No (per-tenant schema) |
| DynamoDB | On-demand capacity | N/A | Yes (partition key) |
| Redis | Cluster mode | N/A | Yes (hash slots) |
| OpenSearch | Horizontal (nodes) | N/A | Yes (indices) |

---

## 12. Architecture Principles

The following principles guide all architectural decisions:

### 12.1 API-First Design

```mermaid
flowchart TB
    subgraph APIFirst["API-First Approach"]
        direction TB
        
        SPEC["OpenAPI Specification"]
        MOCK["Mock Server"]
        IMPL["Implementation"]
        SDK["SDK Generation"]
        DOC["Documentation"]
        
        SPEC --> MOCK
        SPEC --> IMPL
        SPEC --> SDK
        SPEC --> DOC
    end
```

- All services defined via OpenAPI 3.0 specifications
- Specifications are the source of truth
- SDKs auto-generated from specifications
- Breaking changes require version bump

### 12.2 Event-Driven Where Possible

- Prefer async processing for non-critical paths
- Use events for cross-service communication
- Maintain event schema registry
- Support event replay for debugging

### 12.3 Stateless Services

```mermaid
flowchart LR
    subgraph Stateless["Stateless Service Pattern"]
        LB["Load Balancer"]
        S1["Service Instance 1"]
        S2["Service Instance 2"]
        S3["Service Instance 3"]
        STATE["External State Store<br/>Redis/DynamoDB"]
        
        LB --> S1
        LB --> S2
        LB --> S3
        S1 --> STATE
        S2 --> STATE
        S3 --> STATE
    end
```

- No local state in service instances
- Session data in Redis/DynamoDB
- File storage in S3
- Enables seamless scaling and failover

### 12.4 GPU/CPU Workload Separation

```mermaid
flowchart TB
    subgraph Separation["Workload Separation"]
        direction TB
        
        subgraph CPUNodes["CPU Nodes (EKS)"]
            API["API Services<br/>FastAPI/Go"]
            LOGIC["Business Logic"]
        end
        
        subgraph GPUNodes["GPU Nodes (EKS)"]
            INFERENCE["Inference Servers<br/>Triton"]
        end
        
        API -->|"gRPC"| INFERENCE
        INFERENCE -->|"Results"| API
    end
```

- GPU nodes only run inference workloads
- CPU nodes handle API and business logic
- Separate scaling policies per node type
- Cost optimization through bin packing

### 12.5 Modular Monolith + Microservices

```mermaid
flowchart TB
    subgraph Architecture["Service Architecture"]
        direction TB
        
        subgraph Monolith["Control Plane<br/>(Modular Monolith)"]
            AUTH["Auth Module"]
            BILLING["Billing Module"]
            WORKSPACE["Workspace Module"]
        end
        
        subgraph Microservices["Audio Services<br/>(Microservices)"]
            TTS["TTS Service"]
            STT["STT Service"]
            CLONE["Cloning Service"]
        end
        
        Monolith -->|"HTTP"| Microservices
    end
```

- Control plane: Modular monolith (shared deployment)
- Audio services: Separate microservices (independent scaling)
- Clear boundaries enable future extraction
- Reduced operational complexity for control plane

---

## 13. Appendix

### 13.1 Related Documents

| Document | Purpose | Location |
|----------|---------|----------|
| ADR-001 | Technology Stack Decisions | `/docs/03-adr/ADR-001-tech-stack.md` |
| ADR-002 | GPU Strategy | `/docs/03-adr/ADR-002-gpu-strategy.md` |
| ADR-003 | Multi-Agent Architecture | `/docs/03-adr/ADR-003-multi-agent.md` |
| ADR-004 | Database Strategy | `/docs/03-adr/ADR-004-database-strategy.md` |
| Security HLD | Security Architecture | `/docs/02-architecture/security-hld.md` |
| API Design | API Standards | `/docs/04-api/api-design-guide.md` |
| OpenClaw Integration HLD | OpenClaw architecture, data flows | `/docs/11-openclaw-integration/openclaw-integration-hld.md` |
| OpenClaw Integration Strategy | Approach evaluation, phased plan | `/docs/11-openclaw-integration/integration-strategy-approaches.md` |

### 13.2 Glossary

| Term | Definition |
|------|------------|
| **TTS** | Text-to-Speech |
| **STT** | Speech-to-Text |
| **VAD** | Voice Activity Detection |
| **LLM** | Large Language Model |
| **RAG** | Retrieval-Augmented Generation |
| **SFU** | Selective Forwarding Unit (WebRTC) |
| **HPA** | Horizontal Pod Autoscaler |

### 13.3 Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0.0 | 2026-03-11 | Architecture Team | Initial HLD document |

---

## 14. Approval

| Role | Name | Signature | Date |
|------|------|-----------|------|
| CTO | TBD | _____________ | _______ |
| VP Engineering | TBD | _____________ | _______ |
| Principal Architect | TBD | _____________ | _______ |
| Security Lead | TBD | _____________ | _______ |

---

*This document is a living document and will be updated as the architecture evolves.*
