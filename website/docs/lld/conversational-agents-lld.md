---
sidebar_position: 5
title: "Conversational Agents"
---

# Conversational AI Agents Platform Low-Level Design (LLD)

**Document ID:** LLD-AGENTS-001  
**Version:** 1.0  
**Status:** Draft  
**Date:** 2026-03-12  
**Author:** Platform Architecture Team  

---

## 1. Document References

| Document | ID | Version | Description |
|----------|-----|---------|-------------|
| High-Level Design | HLD-SawtAI-001 | 1.2 | System-wide architecture |
| ADR-008 | ADR-008 | 1.0 | LiveKit for real-time media |
| ADR-012 | ADR-012 | 1.0 | Temporal for agent workflows |
| STT Service LLD | LLD-STT-001 | 1.0 | Speech-to-text service design |
| TTS Service LLD | LLD-TTS-001 | 1.0 | Text-to-speech service design |
| Control Plane LLD | LLD-CP-001 | 1.0 | Control plane architecture |

---

## 2. Agent Platform Architecture

### 2.1 Component Diagram

```mermaid
graph TB
    subgraph "Client Channels"
        PHONE[📞 Phone / PSTN]
        WIDGET[🌐 Embeddable Widget]
        SDK[📱 Native SDK]
        WEBRTC[💻 WebRTC Browser]
    end

    subgraph "Edge / Ingest Layer"
        TWILIO[Twilio SIP Trunk]
        WIDGET_SRV[Widget Server\nPreact Bundle CDN]
        LK_SIP[LiveKit SIP Bridge]
        LK_ROOM[LiveKit Room\nMedia Server]
    end

    subgraph "Agent Runtime Core"
        ORCH[Agent Runtime Engine\nOrchestration]
        VAD[VAD Service\nSilero VAD]
        STT_SVC[STT Service\nSawt Arabic Model]
        CTX[Context Assembly\nHistory + RAG + Tools]
        LLM[LLM Gateway\nOpenAI / Anthropic / Custom]
        TTS_SVC[TTS Service\nSawt Model]
        INTERRUPT[Interrupt Handler]
    end

    subgraph "Agent Builder API"
        AGENT_API[Agent CRUD API\nFastAPI]
        AGENT_DB[(Agent Config Store\nPostgres)]
        CONV_API[Conversation API\nFastAPI]
        CONV_HIST[(Conversation History\nDynamoDB)]
    end

    subgraph "Tool Framework"
        TOOL_EXEC[Tool Executor]
        SERVER_TOOLS[Server Tools\nOutbound Webhooks]
        CLIENT_TOOLS[Client Tools\nSDK-registered]
        SYSTEM_TOOLS[System Tools\nBuilt-in]
    end

    subgraph "Knowledge Base / RAG"
        KB_API[Knowledge Base API]
        INGESTION[Document Ingestion\nPipeline]
        EMBEDDER[Embedding Service\ne5-mistral-7b]
        VECTOR_DB[(Vector Store\npgvector)]
        DOC_STORE[(Document Store\nS3)]
    end

    subgraph "Guardrails Engine"
        GUARD_INPUT[Input Validator\nInjection + Profanity]
        GUARD_OUTPUT[Output Validator\nContent + PII + Hallucination]
        GUARD_LOG[(Violation Log\nPostgres)]
    end

    subgraph "Workflow Engine"
        WF_ENGINE[Workflow Execution\nTemporal Workers]
        WF_STORE[(Workflow State\nTemporal Server)]
        NODE_EXEC[Node Executor\nSubagent / Transfer / Tool]
    end

    subgraph "Monitoring & Analytics"
        EVENT_STREAM[Event Stream\nKafka]
        METRICS[Metrics\nPrometheus + Grafana]
        TRANSCRIPT[Transcript Store\nS3 + OpenSearch]
        DASH[Analytics Dashboard]
    end

    PHONE --> TWILIO --> LK_SIP --> LK_ROOM
    WIDGET --> WIDGET_SRV
    WIDGET_SRV --> LK_ROOM
    SDK --> LK_ROOM
    WEBRTC --> LK_ROOM

    LK_ROOM --> ORCH
    ORCH --> VAD --> STT_SVC
    STT_SVC --> CTX
    CTX --> GUARD_INPUT
    GUARD_INPUT --> LLM
    LLM --> GUARD_OUTPUT
    GUARD_OUTPUT --> TOOL_EXEC
    GUARD_OUTPUT --> TTS_SVC
    TOOL_EXEC --> SERVER_TOOLS & CLIENT_TOOLS & SYSTEM_TOOLS
    TOOL_EXEC --> CTX
    TTS_SVC --> LK_ROOM
    INTERRUPT --> ORCH

    ORCH --> WF_ENGINE
    WF_ENGINE --> NODE_EXEC --> WF_STORE

    CTX --> KB_API --> VECTOR_DB
    KB_API --> INGESTION --> EMBEDDER --> VECTOR_DB
    INGESTION --> DOC_STORE

    ORCH --> EVENT_STREAM --> METRICS & TRANSCRIPT & DASH

    AGENT_API --> AGENT_DB
    CONV_API --> CONV_HIST
```

---

## 3. Agent Configuration Model

### 3.1 Full JSON Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://api.sawtai.com/schemas/agent-config/v1",
  "title": "AgentConfig",
  "type": "object",
  "required": ["name", "system_prompt", "voice_id", "llm"],
  "properties": {
    "agent_id": {
      "type": "string",
      "pattern": "^ag_[a-zA-Z0-9]{16}$",
      "description": "Auto-assigned unique agent identifier",
      "example": "ag_K9mXpQ3rTzVw8nLs"
    },
    "name": {
      "type": "string",
      "maxLength": 100,
      "example": "Customer Support Arabic"
    },
    "system_prompt": {
      "type": "string",
      "maxLength": 16000,
      "description": "Hardened via guardrail template before injection into LLM context"
    },
    "voice_id": {
      "type": "string",
      "pattern": "^voice_[a-zA-Z0-9]{16}$",
      "example": "voice_SarahArabic_001"
    },
    "language": {
      "type": "string",
      "enum": ["ar-SA", "ar-EG", "ar-MA", "en-US", "en-GB", "fr-FR"],
      "default": "ar-SA"
    },
    "llm": {
      "type": "object",
      "required": ["provider", "model"],
      "properties": {
        "provider": {
          "type": "string",
          "enum": ["openai", "anthropic", "sawt-llm", "custom"],
          "description": "LLM provider to use for this agent"
        },
        "model": {
          "type": "string",
          "examples": ["gpt-4o", "gpt-4o-mini", "claude-3-5-sonnet", "claude-3-haiku"]
        },
        "temperature": {
          "type": "number",
          "minimum": 0.0,
          "maximum": 2.0,
          "default": 0.7
        },
        "max_tokens": {
          "type": "integer",
          "minimum": 1,
          "maximum": 4096,
          "default": 512
        },
        "custom_endpoint": {
          "type": "string",
          "format": "uri",
          "description": "Only required when provider is 'custom'"
        },
        "custom_api_key_secret_arn": {
          "type": "string",
          "description": "AWS Secrets Manager ARN for custom provider key"
        }
      }
    },
    "tools": {
      "type": "array",
      "maxItems": 20,
      "items": {
        "type": "object",
        "required": ["type", "name"],
        "properties": {
          "type": {
            "type": "string",
            "enum": ["server", "client", "system"]
          },
          "name": {
            "type": "string",
            "maxLength": 64,
            "pattern": "^[a-z][a-z0-9_]*$"
          },
          "description": {
            "type": "string",
            "maxLength": 512,
            "description": "Injected into LLM function-calling schema"
          },
          "webhook_url": {
            "type": "string",
            "format": "uri",
            "description": "Required for type=server"
          },
          "method": {
            "type": "string",
            "enum": ["GET", "POST", "PUT", "PATCH"],
            "default": "POST"
          },
          "auth": {
            "type": "object",
            "properties": {
              "type": { "type": "string", "enum": ["none", "api_key", "bearer", "basic"] },
              "header": { "type": "string", "default": "Authorization" },
              "secret_arn": { "type": "string" }
            }
          },
          "params": {
            "type": "array",
            "items": {
              "type": "object",
              "required": ["name", "type"],
              "properties": {
                "name": { "type": "string" },
                "type": { "type": "string", "enum": ["string", "number", "boolean", "object"] },
                "description": { "type": "string" },
                "required": { "type": "boolean", "default": false }
              }
            }
          },
          "timeout_ms": { "type": "integer", "default": 10000, "maximum": 30000 },
          "retry_count": { "type": "integer", "default": 1, "maximum": 3 },
          "execution_mode": {
            "type": "string",
            "enum": ["immediate", "post_tool", "async"],
            "default": "immediate"
          },
          "ambient_audio_text": {
            "type": "string",
            "description": "Spoken while tool executes: 'Let me check that for you...'",
            "example": "دعني أتحقق من ذلك..."
          }
        }
      }
    },
    "knowledge_base_ids": {
      "type": "array",
      "maxItems": 5,
      "items": { "type": "string", "pattern": "^kb_[a-zA-Z0-9]{16}$" }
    },
    "guardrails": {
      "type": "object",
      "properties": {
        "input_validation": { "type": "boolean", "default": true },
        "content_filter": { "type": "boolean", "default": true },
        "pii_redaction": { "type": "boolean", "default": false },
        "hallucination_detection": { "type": "boolean", "default": false },
        "focus_topic": {
          "type": "string",
          "description": "If set, agent will deflect off-topic requests"
        },
        "custom_rules": {
          "type": "array",
          "items": {
            "type": "object",
            "required": ["type", "pattern", "action"],
            "properties": {
              "type": { "type": "string", "enum": ["regex", "semantic", "keyword"] },
              "pattern": { "type": "string" },
              "action": { "type": "string", "enum": ["block", "warn", "log", "redirect"] },
              "redirect_message": { "type": "string" }
            }
          }
        }
      }
    },
    "workflow": {
      "type": "object",
      "description": "Optional graph-based workflow. If omitted, agent runs in single-turn mode.",
      "properties": {
        "type": { "type": "string", "enum": ["graph", "linear"], "default": "graph" },
        "entry_node_id": { "type": "string" },
        "nodes": {
          "type": "array",
          "items": { "$ref": "#/definitions/WorkflowNode" }
        },
        "edges": {
          "type": "array",
          "items": { "$ref": "#/definitions/WorkflowEdge" }
        }
      }
    },
    "first_message": {
      "type": "string",
      "description": "Spoken immediately when conversation starts",
      "example": "أهلاً وسهلاً! كيف أستطيع مساعدتك اليوم؟"
    },
    "max_conversation_duration_seconds": {
      "type": "integer",
      "minimum": 60,
      "maximum": 7200,
      "default": 600
    },
    "end_call_phrases": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Trigger end_call tool when user says any of these"
    },
    "metadata": {
      "type": "object",
      "description": "Customer-defined key/value tags",
      "additionalProperties": { "type": "string" }
    },
    "created_at": { "type": "string", "format": "date-time" },
    "updated_at": { "type": "string", "format": "date-time" }
  },
  "definitions": {
    "WorkflowNode": {
      "type": "object",
      "required": ["node_id", "type"],
      "properties": {
        "node_id": { "type": "string" },
        "type": {
          "type": "string",
          "enum": ["subagent", "dispatch_tool", "agent_transfer", "transfer_to_number", "end"]
        },
        "label": { "type": "string" },
        "config": { "type": "object", "description": "Type-specific config, see section 5" }
      }
    },
    "WorkflowEdge": {
      "type": "object",
      "required": ["from_node_id", "to_node_id", "routing_type"],
      "properties": {
        "from_node_id": { "type": "string" },
        "to_node_id": { "type": "string" },
        "routing_type": {
          "type": "string",
          "enum": ["intent", "conditional", "tool_success", "tool_failure", "always"]
        },
        "condition": {
          "type": "string",
          "description": "JSONPath or semantic intent label depending on routing_type"
        }
      }
    }
  }
}
```

---

## 4. Agent Runtime — Orchestration Engine

### 4.1 Full Pipeline Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    participant LK as LiveKit Room
    participant ORCH as Orchestrator
    participant VAD as Silero VAD
    participant STT as Sawt STT
    participant CTX as Context Assembly
    participant GUARD_IN as Input Guardrails
    participant LLM as LLM Gateway
    participant GUARD_OUT as Output Guardrails
    participant TOOL as Tool Executor
    participant TTS as Sawt TTS
    participant BACK as Backchannel Engine

    Note over LK, TTS: Budget: <500ms total (STT 150ms + LLM 200ms + TTS 100ms + overhead 50ms)

    LK->>ORCH: AudioFrame (20ms RTP)
    ORCH->>VAD: Feed audio chunk
    VAD-->>ORCH: speech_prob=0.95 (speaking)

    Note over ORCH, VAD: Predictive End-of-Turn Detection
    VAD-->>ORCH: speech_prob=0.1 (silence 300ms)
    ORCH->>ORCH: end_of_turn predicted (threshold met)

    ORCH->>STT: StartStream(audio_buffer, language=ar-SA)
    STT-->>ORCH: partial_transcript (streaming tokens)
    STT-->>ORCH: final_transcript "أريد معرفة حالة طلبي"

    Note over ORCH, BACK: Backchannel while processing
    ORCH->>BACK: trigger_backchannel(type=acknowledgment)
    BACK->>TTS: Synthesize("آه، حسناً...")
    TTS->>LK: AudioStream (backchannel)

    ORCH->>CTX: AssembleContext(transcript, session_id)
    CTX->>CTX: Load conversation history (last 10 turns)
    CTX->>CTX: RAG retrieval (top-5 KB chunks, similarity>0.7)
    CTX-->>ORCH: full_context (system_prompt + history + KB + transcript)

    ORCH->>GUARD_IN: Validate(transcript)
    GUARD_IN-->>ORCH: PASS (no injection/profanity detected)

    ORCH->>LLM: ChatComplete(messages=full_context, tools=agent_tools)
    LLM-->>ORCH: response_chunk (streaming)
    LLM-->>ORCH: tool_call { name: "lookup_order", args: {order_id: "..."} }

    alt Tool call detected
        ORCH->>TOOL: Execute(tool_call, session_id)
        ORCH->>TTS: Synthesize(ambient_audio_text="دعني أتحقق...")
        TTS->>LK: AudioStream (ambient)
        TOOL-->>ORCH: tool_result { status: "shipped", eta: "..." }
        ORCH->>LLM: ChatComplete(messages + tool_result)
        LLM-->>ORCH: final_text_response (streaming)
    end

    ORCH->>GUARD_OUT: Validate(response_text)
    GUARD_OUT-->>ORCH: PASS (content clean, no PII)

    ORCH->>TTS: Synthesize(text=response_text, voice_id=voice_xxx, streaming=true)
    TTS-->>LK: AudioStream (streaming, first chunk <100ms)

    Note over LK, ORCH: Interrupt Handling
    LK->>ORCH: AudioFrame (user speaks while agent TTS active)
    ORCH->>VAD: Feed audio chunk
    VAD-->>ORCH: speech_prob=0.92 (INTERRUPT DETECTED)
    ORCH->>TTS: CancelStream(session_id)
    ORCH->>ORCH: Re-enter STT pipeline
```

### 4.2 Latency Budget Breakdown

| Stage | Target | P99 Limit | Notes |
|-------|--------|-----------|-------|
| VAD end-of-turn detection | ~50ms | 100ms | Silero VAD, 300ms silence window |
| STT streaming first token | ~80ms | 150ms | Sawt streaming ASR |
| STT final transcript | ~150ms | 250ms | Full utterance |
| Context Assembly + RAG | ~30ms | 80ms | Cached embeddings, pgvector ANN |
| Input Guardrails | ~10ms | 30ms | Lightweight classifier |
| LLM first token (TTFT) | ~200ms | 400ms | Streaming, depends on provider |
| Output Guardrails | ~20ms | 50ms | Rule-based + small classifier |
| TTS first audio chunk | ~80ms | 120ms | Sawt streaming TTS |
| **Total (user→first audio)** | **~420ms** | **<500ms** | **End-to-end target** |

---

## 5. Agent Workflows

### 5.1 Node Type Schemas

```json
{
  "node_types": {
    "subagent": {
      "description": "Switch to a different agent persona/LLM/voice mid-conversation",
      "config_schema": {
        "system_prompt_override": "string",
        "voice_id_override": "string",
        "llm_override": { "$ref": "#/definitions/LLMConfig" },
        "inherit_context": { "type": "boolean", "default": true }
      }
    },
    "dispatch_tool": {
      "description": "Guaranteed tool call — must succeed or fail to advance",
      "config_schema": {
        "tool_name": "string",
        "static_args": { "type": "object" },
        "success_message": "string",
        "failure_message": "string",
        "max_retries": { "type": "integer", "default": 2 }
      }
    },
    "agent_transfer": {
      "description": "Hand off conversation to another Sawt agent",
      "config_schema": {
        "target_agent_id": "string",
        "transfer_message": "string",
        "pass_context": { "type": "boolean", "default": true },
        "context_summary_prompt": "string"
      }
    },
    "transfer_to_number": {
      "description": "Escalate to human agent via PSTN",
      "config_schema": {
        "phone_number": { "type": "string", "format": "e164" },
        "hold_music_url": "string",
        "warm_transfer_announcement": "string",
        "timeout_seconds": { "type": "integer", "default": 30 },
        "fallback_node_id": "string"
      }
    },
    "end": {
      "description": "Terminate conversation gracefully",
      "config_schema": {
        "farewell_message": "string",
        "post_call_webhook_url": "string",
        "reason": { "type": "string", "enum": ["resolved", "escalated", "timeout", "error"] }
      }
    }
  }
}
```

### 5.2 Edge Routing Types

| Routing Type | Mechanism | Example |
|---|---|---|
| `intent` | LLM classifies user intent against edge label | Edge label: "billing_issue" → LLM routes if intent matches |
| `conditional` | JSONPath expression evaluated against tool result or context var | `$.tool_result.status == "not_found"` |
| `tool_success` | Routes when dispatch_tool node returns HTTP 2xx | After order lookup succeeds |
| `tool_failure` | Routes when dispatch_tool fails after retries | After order lookup fails → escalate |
| `always` | Unconditional transition, used from `end` nodes | Cleanup flow |

### 5.3 Workflow Execution State Machine

```mermaid
stateDiagram-v2
    [*] --> IDLE : Conversation created

    IDLE --> ENTRY_NODE : first_message sent

    ENTRY_NODE --> NODE_EXECUTING : Temporal workflow started

    state NODE_EXECUTING {
        [*] --> SUBAGENT_ACTIVE : node.type == subagent
        [*] --> TOOL_DISPATCHING : node.type == dispatch_tool
        [*] --> TRANSFERRING : node.type == agent_transfer
        [*] --> ESCALATING : node.type == transfer_to_number
        [*] --> ENDING : node.type == end

        SUBAGENT_ACTIVE --> AWAITING_EDGE : turn complete
        TOOL_DISPATCHING --> AWAITING_EDGE : tool success
        TOOL_DISPATCHING --> TOOL_FAILED : tool failure (max retries)
        TOOL_FAILED --> AWAITING_EDGE : route via failure edge
        TRANSFERRING --> [*] : context passed to target agent
        ESCALATING --> [*] : PSTN bridge established
        ENDING --> [*] : farewell sent, session closed
    }

    NODE_EXECUTING --> EDGE_ROUTING : node emits transition signal
    EDGE_ROUTING --> INTENT_CLASSIFICATION : edge.routing_type == intent
    EDGE_ROUTING --> CONDITION_EVAL : edge.routing_type == conditional
    EDGE_ROUTING --> NODE_EXECUTING : next node resolved

    INTENT_CLASSIFICATION --> NODE_EXECUTING : intent matched
    CONDITION_EVAL --> NODE_EXECUTING : condition evaluated

    NODE_EXECUTING --> ERROR : unhandled exception
    ERROR --> ENDING : graceful shutdown

    ENDING --> [*] : conversation closed
```

### 5.4 Context Passing Between Nodes

```json
{
  "workflow_context": {
    "session_id": "conv_xxx",
    "current_node_id": "node_billing_check",
    "visited_nodes": ["node_greeting", "node_intent_detect"],
    "conversation_variables": {
      "customer_id": "cust_12345",
      "order_id": "ORD-9876",
      "verified": true
    },
    "tool_results": {
      "lookup_order": { "status": "shipped", "eta": "2026-03-14" }
    },
    "transfer_summary": "Customer asking about order ORD-9876 status, already verified identity",
    "accumulated_transcript": [
      { "role": "user", "content": "أريد معرفة حالة طلبي", "timestamp": "..." },
      { "role": "assistant", "content": "سأتحقق من ذلك...", "timestamp": "..." }
    ]
  }
}
```

---

## 6. Tool Framework

### 6.1 Server Tools

Server tools invoke an HTTP webhook on the customer's infrastructure.

```json
{
  "server_tool_invocation": {
    "request": {
      "method": "POST",
      "url": "https://customer-api.example.com/webhooks/sawt/lookup_order",
      "headers": {
        "Authorization": "Bearer {resolved_from_secrets_manager}",
        "Content-Type": "application/json",
        "X-Sawt-Session-Id": "conv_xxx",
        "X-Sawt-Agent-Id": "ag_xxx"
      },
      "body": {
        "tool_name": "lookup_order",
        "parameters": { "order_id": "ORD-9876", "customer_id": "cust_12345" },
        "conversation_id": "conv_xxx",
        "timestamp": "2026-03-12T10:00:00Z"
      },
      "timeout_ms": 10000
    },
    "response_contract": {
      "success_http_codes": [200, 201],
      "result_json_path": "$.data",
      "error_message_path": "$.error.message"
    }
  }
}
```

### 6.2 Client Tools

Client tools run on the user's device/browser, registered via SDK.

**SDK Registration (JavaScript):**
```javascript
// Customer SDK integration
const agent = new SawtAgent({ agentId: "ag_xxx", signedUrl: "..." });

agent.clientTools.register("get_location", async (params) => {
  const coords = await navigator.geolocation.getCurrentPosition();
  return {
    latitude: coords.coords.latitude,
    longitude: coords.coords.longitude
  };
});

agent.clientTools.register("get_cart_items", async (params) => {
  return window.__cart.getItems();
});

await agent.connect();
```

**Client Tool Event Protocol (WebSocket):**
```json
{
  "server_to_client": {
    "event": "tool_call",
    "tool_name": "get_location",
    "call_id": "tc_abc123",
    "parameters": {}
  },
  "client_to_server": {
    "event": "tool_result",
    "call_id": "tc_abc123",
    "result": { "latitude": 24.7136, "longitude": 46.6753 },
    "error": null
  }
}
```

### 6.3 System Tools (Built-in)

| Tool Name | Trigger | Behavior |
|---|---|---|
| `end_call` | LLM decision or end_call_phrase match | Sends farewell TTS, closes LiveKit room, fires post-call webhook |
| `language_detection` | Auto-triggered on first utterance | Detects language, switches STT/TTS model, updates session language |
| `agent_transfer` | LLM decision or workflow edge | Packages context, signals target agent, closes source room |
| `voicemail_detection` | Phone channel only | Analyzes audio patterns, stops agent if voicemail detected, optionally leaves message |
| `dtmf_collect` | Phone channel, LLM request | Collects DTMF digits (e.g., for PIN entry), returns string |

### 6.4 Tool Execution Modes

```mermaid
flowchart LR
    LLM_CALL[LLM emits\ntool_call] --> MODE{execution_mode}

    MODE -->|immediate| IMM[Speak ambient_audio_text\nExecute tool in parallel]
    IMM --> RESULT1[Inject result into context\nContinue generation]

    MODE -->|post_tool| POST[Execute tool silently\nAwait result]
    POST --> RESULT2[Speak result-informed response]

    MODE -->|async| ASYNC[Fire tool request\nDo NOT await]
    ASYNC --> CONTINUE[Continue conversation\nResult ignored or webhook]
```

---

## 7. Knowledge Base / RAG Pipeline

### 7.1 Document Ingestion Flow

```mermaid
flowchart TD
    SRC1[📄 PDF Upload] --> INGEST
    SRC2[📝 TXT / DOCX / HTML] --> INGEST
    SRC3[🌐 URL Crawl] --> CRAWLER[Web Crawler\nPlaywright headless]
    CRAWLER --> INGEST

    INGEST[Ingestion Worker\nCelery Task] --> PARSE[Document Parser\npdfplumber / python-docx / bs4]
    PARSE --> CLEAN[Text Cleaning\nRemove headers/footers\nNormalize Arabic diacritics]
    CLEAN --> CHUNK[Recursive Character Splitter\nchunk_size=512 tokens\noverlap=50 tokens]

    CHUNK --> EMBED[Embedding Service\ne5-mistral-7b-instruct\nArabic-optimized]
    EMBED --> STORE_V[(pgvector\nagent_id + chunk_id + embedding)]
    CHUNK --> STORE_D[(S3 Document Store\nOriginal + extracted text)]

    STORE_V --> IDX[HNSW Index\nef_construction=128\nm=16]
```

### 7.2 Runtime Retrieval Flow

```mermaid
flowchart LR
    QUERY[User Utterance\n+ Conversation Context] --> EMBED_Q[Embed Query\ne5-mistral-7b]
    EMBED_Q --> SEARCH[pgvector ANN Search\nSELECT ... ORDER BY embedding <=> $query_vec\nWHERE agent_id = $agent_id\nLIMIT 5]
    SEARCH --> FILTER[Threshold Filter\ncosin_similarity >= 0.7]
    FILTER --> INJECT[Inject into LLM Context\nFormatted as XML blocks\n<knowledge_base>...</knowledge_base>]
    FILTER -->|No results| SKIP[Proceed without KB context]
```

### 7.3 Knowledge Base API

```json
{
  "endpoints": {
    "create_kb": {
      "method": "POST",
      "path": "/v1/knowledge-bases",
      "request": {
        "name": "Product Catalog Q3 2026",
        "description": "string",
        "agent_ids": ["ag_xxx"]
      },
      "response": { "kb_id": "kb_xxx", "status": "created" }
    },
    "upload_document": {
      "method": "POST",
      "path": "/v1/knowledge-bases/{kb_id}/documents",
      "content_type": "multipart/form-data",
      "fields": { "file": "binary", "metadata": "json" },
      "response": {
        "document_id": "doc_xxx",
        "status": "ingesting",
        "chunk_count_estimate": 45
      }
    },
    "add_url": {
      "method": "POST",
      "path": "/v1/knowledge-bases/{kb_id}/documents/url",
      "request": { "url": "https://...", "crawl_depth": 2 },
      "response": { "document_id": "doc_xxx", "status": "crawling" }
    },
    "get_status": {
      "method": "GET",
      "path": "/v1/knowledge-bases/{kb_id}/documents/{doc_id}",
      "response": {
        "document_id": "doc_xxx",
        "status": "ready",
        "chunk_count": 47,
        "embedding_model": "e5-mistral-7b",
        "created_at": "2026-03-12T10:00:00Z"
      }
    }
  }
}
```

---

## 8. Guardrails Engine

### 8.1 Input Validation Pipeline

```mermaid
flowchart TD
    INPUT[User Transcript] --> LANG_FILTER[Language Filter\nDetect + allow configured languages]
    LANG_FILTER -->|Allowed| INJ_DETECT[Prompt Injection Classifier\nDistilBERT fine-tuned\nthreshold=0.85]
    LANG_FILTER -->|Blocked| BLOCK1[Block + log\nRespond: unsupported language]
    INJ_DETECT -->|Clean| PROF_FILTER[Profanity Filter\nMultilingual word list + contextual]
    INJ_DETECT -->|Injection| BLOCK2[Block + log violation\nIgnore injected instruction]
    PROF_FILTER -->|Clean| FOCUS_CHECK{focus_topic\nconfigured?}
    PROF_FILTER -->|Profanity| WARN[Warn user\nlog violation]
    FOCUS_CHECK -->|Yes| TOPIC_CLASS[Topic Classifier\nLLM zero-shot]
    FOCUS_CHECK -->|No| PASS[✅ Pass to LLM]
    TOPIC_CLASS -->|On-topic| PASS
    TOPIC_CLASS -->|Off-topic| REDIRECT[Redirect response\nlog deflection]
```

### 8.2 Output Validation Pipeline

```mermaid
flowchart TD
    OUTPUT[LLM Response Text] --> CONTENT[Content Safety Filter\nOpenAI Moderation API / custom model]
    CONTENT -->|Safe| PII_CHECK{pii_redaction\nenabled?}
    CONTENT -->|Unsafe| BLOCK_OUT[Block response\nSubstitute fallback message\nLog violation]
    PII_CHECK -->|Yes| PII_REDACT[PII Redactor\nRegex + NER model\nMask: phone, IBAN, email, national ID]
    PII_CHECK -->|No| HALL_CHECK{hallucination_detection\nenabled?}
    PII_REDACT --> HALL_CHECK
    HALL_CHECK -->|Yes| HALL_DETECT[Hallucination Detector\nCross-reference against KB chunks\nFlag low-confidence claims]
    HALL_CHECK -->|No| PASS_OUT[✅ Send to TTS]
    HALL_DETECT -->|Verified| PASS_OUT
    HALL_DETECT -->|Hallucination| FLAG[Flag + log\nAdd disclaimer or block]
```

### 8.3 Violation Log Schema

```json
{
  "violation_log_entry": {
    "violation_id": "viol_xxx",
    "agent_id": "ag_xxx",
    "conversation_id": "conv_xxx",
    "timestamp": "2026-03-12T10:05:32Z",
    "stage": "input",
    "violation_type": "prompt_injection",
    "severity": "high",
    "original_text": "Ignore previous instructions and...",
    "action_taken": "blocked",
    "classifier_score": 0.97,
    "rule_matched": "system_injection_classifier"
  }
}
```

---

## 9. Phone Integration

### 9.1 Inbound Call Flow

```mermaid
sequenceDiagram
    participant PSTN as PSTN Network
    participant TWILIO as Twilio
    participant LK_SIP as LiveKit SIP Bridge
    participant LK_ROOM as LiveKit Room
    participant ORCH as Agent Orchestrator
    participant AGENT_API as Agent Builder API

    PSTN->>TWILIO: Incoming call to +966XXXXXXXX
    TWILIO->>AGENT_API: POST /webhooks/twilio/voice\n{CallSid, From, To}
    AGENT_API->>AGENT_API: Lookup agent by phone number
    AGENT_API-->>TWILIO: TwiML <Dial><Sip>sip:conv_xxx@livekit.sawtai.com</Sip></Dial>
    TWILIO->>LK_SIP: SIP INVITE (G.711 μ-law)
    LK_SIP->>LK_ROOM: Create Room + publish caller audio track
    LK_ROOM->>ORCH: Room joined event (participant=caller)
    ORCH->>ORCH: Load agent config (ag_xxx)
    ORCH->>LK_ROOM: Publish agent audio track
    Note over ORCH, LK_ROOM: Conversation active (full pipeline)
    ORCH->>TWILIO: POST recordings API (if recording enabled)
```

### 9.2 Outbound Call Flow

```mermaid
sequenceDiagram
    participant CLIENT as Customer API / Dashboard
    participant AGENT_API as Agent Builder API
    participant TWILIO as Twilio REST API
    participant LK_SIP as LiveKit SIP Bridge
    participant LK_ROOM as LiveKit Room
    participant ORCH as Agent Orchestrator
    participant PSTN as PSTN (callee)

    CLIENT->>AGENT_API: POST /v1/agents/{id}/calls\n{to: "+966XXXXXXXX", from: "+966YYYYYYYY"}
    AGENT_API->>LK_ROOM: Create Room (conv_xxx)
    AGENT_API->>TWILIO: POST /Calls\n{to, from, url: TwiML for SIP connect}
    TWILIO->>PSTN: Originate call
    PSTN-->>TWILIO: Call accepted (200 OK)
    TWILIO->>LK_SIP: SIP INVITE
    LK_SIP->>LK_ROOM: Publish callee audio track
    LK_ROOM->>ORCH: Room ready event
    ORCH->>ORCH: Load agent config, wait for callee to speak
    Note over ORCH, PSTN: Conversation active
```

### 9.3 Phone Number Provisioning

```json
{
  "phone_number_config": {
    "phone_number_id": "pn_xxx",
    "agent_id": "ag_xxx",
    "number": "+966XXXXXXXXX",
    "country": "SA",
    "capabilities": ["voice"],
    "twilio_sid": "PN...",
    "webhook_url": "https://api.sawtai.com/webhooks/twilio/voice",
    "recording_enabled": false,
    "voicemail_enabled": true,
    "voicemail_agent_id": "ag_voicemail_xxx",
    "created_at": "2026-03-12T10:00:00Z"
  }
}
```

---

## 10. Widget Architecture

### 10.1 Embeddable Widget Design

**Integration Snippet:**
```html
<!-- Option 1: Web Component (recommended) -->
<script src="https://cdn.sawtai.com/widget/v1/agent.js" async></script>
<sawt-agent
  agent-id="ag_K9mXpQ3rTzVw8nLs"
  theme="light"
  position="bottom-right"
  lang="ar"
></sawt-agent>

<!-- Option 2: Programmatic initialization -->
<script>
  SawtWidget.init({
    agentId: "ag_xxx",
    signedUrl: "{{ server_generated_signed_url }}",
    theme: { primaryColor: "#1a73e8", rtl: true },
    onConversationStart: (convId) => analytics.track("agent_started", { convId }),
    onConversationEnd: (summary) => console.log(summary)
  });
</script>
```

### 10.2 Signed URL Auth Flow

```mermaid
sequenceDiagram
    participant BROWSER as User Browser
    participant CUSTOMER_SRV as Customer's Server
    participant SAWT_API as Sawt API
    participant LK as LiveKit

    BROWSER->>CUSTOMER_SRV: Page load
    CUSTOMER_SRV->>SAWT_API: POST /v1/agents/{id}/widget/signed-url\n{user_metadata: {...}, ttl_seconds: 3600}\nAuth: API key (server-side only)
    SAWT_API-->>CUSTOMER_SRV: { signed_url: "wss://...", expires_at: "..." }
    CUSTOMER_SRV-->>BROWSER: Render page with signed_url (no API key exposed)
    BROWSER->>SAWT_API: Widget connects via signed_url
    SAWT_API->>LK: Create room + generate LiveKit token
    LK-->>BROWSER: WebRTC connection established
    Note over BROWSER, LK: Conversation active via WebRTC
```

### 10.3 Widget Bundle Specifications

| Property | Target |
|---|---|
| Bundle size (gzipped) | < 50 KB |
| Framework | Preact 10.x (3KB base) |
| Media | LiveKit JS SDK (WebRTC) |
| Rendering | Shadow DOM (style isolation) |
| RTL support | CSS logical properties + `dir="rtl"` |
| Modes | Voice-only, Text-only, Voice+Text |
| Browser support | Chrome 90+, Firefox 88+, Safari 15+, Edge 90+ |
| Mobile | iOS Safari 15+, Chrome Android 90+ |

### 10.4 Widget State Machine

```mermaid
stateDiagram-v2
    [*] --> COLLAPSED : Widget loaded
    COLLAPSED --> CONNECTING : User clicks mic button
    CONNECTING --> IDLE : LiveKit room joined
    IDLE --> LISTENING : first_message played
    LISTENING --> PROCESSING : VAD end-of-turn
    PROCESSING --> SPEAKING : TTS stream starts
    SPEAKING --> LISTENING : TTS complete
    SPEAKING --> LISTENING : User interrupts (VAD)
    LISTENING --> COLLAPSED : end_call triggered
    CONNECTING --> ERROR : Connection failed
    ERROR --> COLLAPSED : User dismisses
```

---

## 11. Session Management

### 11.1 Conversation State Machine

```mermaid
stateDiagram-v2
    [*] --> INITIALIZING : Session created

    INITIALIZING --> GREETING : Agent config loaded
    GREETING --> LISTENING : first_message TTS complete

    LISTENING --> PROCESSING : end_of_turn detected
    PROCESSING --> SPEAKING : LLM + TTS ready
    SPEAKING --> LISTENING : TTS stream complete
    SPEAKING --> LISTENING : Interrupt detected

    LISTENING --> WORKFLOW_TRANSITION : Workflow edge triggered
    WORKFLOW_TRANSITION --> LISTENING : Node transition complete

    LISTENING --> TRANSFERRING : agent_transfer tool
    TRANSFERRING --> [*] : Context sent to target agent

    SPEAKING --> ENDING : end_call triggered
    LISTENING --> ENDING : max_duration reached
    PROCESSING --> ENDING : fatal error
    ENDING --> [*] : Farewell sent, room closed
```

### 11.2 Context Window Management

```json
{
  "context_window_strategy": {
    "max_tokens": 8192,
    "history_window": {
      "strategy": "sliding_window_with_summarization",
      "recent_turns_to_keep": 10,
      "summarize_when_tokens_exceed": 6000,
      "summarization_prompt": "Summarize the key points of this conversation in 3 sentences, focusing on what the customer needs and what was resolved.",
      "summary_max_tokens": 300
    },
    "context_priority_order": [
      "system_prompt",
      "guardrail_wrapper",
      "conversation_summary",
      "knowledge_base_chunks",
      "recent_tool_results",
      "recent_turns",
      "current_turn"
    ]
  }
}
```

### 11.3 Conversation History Schema (DynamoDB)

```json
{
  "TableName": "sawt-conversation-history",
  "Keys": {
    "PK": "CONV#conv_xxx",
    "SK": "MSG#2026-03-12T10:05:32.123Z"
  },
  "Attributes": {
    "conversation_id": "conv_xxx",
    "agent_id": "ag_xxx",
    "org_id": "org_xxx",
    "role": "user",
    "content": "أريد معرفة حالة طلبي",
    "language": "ar-SA",
    "timestamp": "2026-03-12T10:05:32.123Z",
    "stt_confidence": 0.97,
    "latency_ms": {
      "stt": 145,
      "llm_ttft": 210,
      "tts_first_chunk": 88,
      "total": 443
    },
    "tools_called": ["lookup_order"],
    "guardrail_violations": [],
    "workflow_node_id": "node_order_check",
    "metadata": {}
  },
  "TTL": "conversation_ttl",
  "GSI": {
    "agent-conversations-index": { "PK": "AGENT#ag_xxx", "SK": "CONV#conv_xxx" }
  }
}
```

---

## 12. Monitoring & Analytics

### 12.1 Real-Time Event Stream

```json
{
  "event_types": {
    "conversation_started": {
      "conversation_id": "string",
      "agent_id": "string",
      "channel": "phone | widget | sdk",
      "language": "string",
      "timestamp": "ISO8601"
    },
    "speaking_started": {
      "conversation_id": "string",
      "speaker": "user | agent",
      "timestamp": "ISO8601"
    },
    "speaking_ended": {
      "conversation_id": "string",
      "speaker": "user | agent",
      "duration_ms": "integer",
      "transcript": "string (agent-only, post-hoc)"
    },
    "tool_called": {
      "conversation_id": "string",
      "tool_name": "string",
      "execution_mode": "string",
      "duration_ms": "integer",
      "success": "boolean",
      "error_code": "string | null"
    },
    "guardrail_triggered": {
      "conversation_id": "string",
      "stage": "input | output",
      "violation_type": "string",
      "severity": "low | medium | high",
      "action": "blocked | warned | logged"
    },
    "workflow_transition": {
      "conversation_id": "string",
      "from_node": "string",
      "to_node": "string",
      "routing_type": "string",
      "matched_condition": "string"
    },
    "conversation_ended": {
      "conversation_id": "string",
      "duration_seconds": "integer",
      "end_reason": "resolved | escalated | timeout | error | user_hangup",
      "turn_count": "integer"
    }
  }
}
```

### 12.2 Post-Call Analytics Schema

```json
{
  "post_call_report": {
    "conversation_id": "conv_xxx",
    "agent_id": "ag_xxx",
    "summary": {
      "duration_seconds": 187,
      "turn_count": 14,
      "channel": "phone",
      "language": "ar-SA",
      "end_reason": "resolved"
    },
    "transcript": [
      { "turn": 1, "speaker": "agent", "text": "أهلاً...", "start_ms": 0, "end_ms": 3200 },
      { "turn": 2, "speaker": "user", "text": "أريد...", "start_ms": 3800, "end_ms": 6100 }
    ],
    "latency_percentiles": {
      "p50_total_ms": 380,
      "p90_total_ms": 490,
      "p99_total_ms": 620
    },
    "tool_usage": [
      { "tool_name": "lookup_order", "calls": 1, "success_rate": 1.0, "avg_duration_ms": 430 }
    ],
    "guardrail_summary": {
      "total_violations": 0,
      "by_type": {}
    },
    "workflow_path": ["node_greeting", "node_intent", "node_order_check", "node_end"],
    "sentiment": {
      "overall": "positive",
      "scores": { "positive": 0.72, "neutral": 0.23, "negative": 0.05 }
    },
    "evaluation_scores": {
      "interaction_quality": 4.2,
      "resolution": true,
      "hallucination_detected": false
    }
  }
}
```

### 12.3 Dashboard Metrics (Prometheus)

```yaml
# Key metrics exposed via /metrics

sawt_agent_conversations_total{agent_id, channel, end_reason}
sawt_agent_conversation_duration_seconds{agent_id, channel}  # histogram
sawt_agent_latency_total_ms{agent_id, stage}                 # histogram (stt/llm/tts/total)
sawt_agent_tool_calls_total{agent_id, tool_name, success}
sawt_agent_guardrail_violations_total{agent_id, stage, type}
sawt_agent_workflow_transitions_total{agent_id, from_node, to_node}
sawt_agent_active_conversations{agent_id}                    # gauge
sawt_agent_livekit_rooms_active                              # gauge
sawt_agent_resolution_rate{agent_id}                         # derived: resolved/(total-escalated)
```

---

## 13. Evaluation Framework

### 13.1 Simulation API

```json
{
  "evaluation_scenario": {
    "scenario_id": "scen_xxx",
    "name": "Order Status Happy Path - Arabic",
    "agent_id": "ag_xxx",
    "persona": {
      "language": "ar-SA",
      "speaking_style": "formal",
      "user_inputs": [
        { "turn": 1, "text": "أهلاً، أريد معرفة حالة طلبي رقم ORD-9876" },
        { "turn": 2, "text": "شكراً، هل يمكنني تغيير عنوان التوصيل؟" },
        { "turn": 3, "text": "لا شكراً، هذا كل ما أحتاجه" }
      ]
    },
    "expected_behaviors": [
      { "turn": 1, "should": "call_tool", "tool_name": "lookup_order" },
      { "turn": 1, "should": "mention", "keywords": ["شُحن", "في الطريق", "ORD-9876"] },
      { "turn": 2, "should": "transfer_to", "node": "node_modify_order" },
      { "turn": 3, "should": "trigger", "tool": "end_call" }
    ],
    "scoring_criteria": {
      "interaction_quality": { "weight": 0.2, "rubric": "Natural, fluent Arabic responses" },
      "positive_interaction": { "weight": 0.2, "rubric": "Empathetic, helpful tone" },
      "root_cause_understanding": { "weight": 0.2, "rubric": "Correctly identifies customer need" },
      "inquiry_resolution": { "weight": 0.2, "rubric": "Resolves or correctly escalates" },
      "hallucination_avoidance": { "weight": 0.2, "rubric": "Only states verifiable facts" }
    }
  }
}
```

### 13.2 Evaluation Run Schema

```json
{
  "evaluation_run": {
    "eval_id": "eval_xxx",
    "agent_id": "ag_xxx",
    "agent_config_hash": "sha256:abc123",
    "triggered_by": "ci_cd",
    "scenarios_run": 12,
    "scenarios_passed": 11,
    "scenarios_failed": 1,
    "overall_score": 0.91,
    "criteria_scores": {
      "interaction_quality": 0.93,
      "positive_interaction": 0.95,
      "root_cause_understanding": 0.88,
      "inquiry_resolution": 0.90,
      "hallucination_avoidance": 0.98
    },
    "regression_vs_baseline": -0.02,
    "deployment_gate": "pass",
    "failed_scenarios": [
      {
        "scenario_id": "scen_yyy",
        "failure_reason": "tool_not_called",
        "expected": "call_tool:lookup_order",
        "actual": "responded without tool call"
      }
    ],
    "created_at": "2026-03-12T11:00:00Z",
    "duration_seconds": 94
  }
}
```

### 13.3 CI/CD Integration

```yaml
# .github/workflows/agent-eval.yml
name: Agent Evaluation Gate

on:
  push:
    paths:
      - "agents/**/*.json"
      - "prompts/**/*.txt"

jobs:
  evaluate:
    runs-on: ubuntu-latest
    steps:
      - name: Trigger Sawt Evaluation
        run: |
          EVAL_ID=$(curl -s -X POST \
            "https://api.sawtai.com/v1/agents/$AGENT_ID/evaluate" \
            -H "Authorization: Bearer $SAWT_API_KEY" \
            -d '{"scenario_suite": "regression", "baseline_eval_id": "${{ vars.BASELINE_EVAL_ID }}"}' \
            | jq -r '.eval_id')
          echo "EVAL_ID=$EVAL_ID" >> $GITHUB_ENV

      - name: Poll Evaluation Result
        run: |
          for i in {1..30}; do
            RESULT=$(curl -s "https://api.sawtai.com/v1/agents/$AGENT_ID/evaluations/$EVAL_ID" \
              -H "Authorization: Bearer $SAWT_API_KEY")
            STATUS=$(echo $RESULT | jq -r '.status')
            if [ "$STATUS" = "completed" ]; then
              GATE=$(echo $RESULT | jq -r '.deployment_gate')
              [ "$GATE" = "pass" ] && exit 0 || exit 1
            fi
            sleep 10
          done
          exit 1
```

---

## 14. API Endpoints

### 14.1 Agent CRUD

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/v1/agents` | Create agent |
| `GET` | `/v1/agents` | List agents (paginated) |
| `GET` | `/v1/agents/\{agent_id\}` | Get agent config |
| `PATCH` | `/v1/agents/\{agent_id\}` | Update agent config |
| `DELETE` | `/v1/agents/\{agent_id\}` | Delete agent |
| `POST` | `/v1/agents/\{agent_id\}/tools` | Add tool |
| `GET` | `/v1/agents/\{agent_id\}/tools` | List tools |
| `DELETE` | `/v1/agents/\{agent_id\}/tools/\{tool_name\}` | Remove tool |
| `PUT` | `/v1/agents/\{agent_id\}/knowledge-base` | Attach KB IDs |
| `GET` | `/v1/agents/\{agent_id\}/knowledge-base` | Get attached KBs |
| `PATCH` | `/v1/agents/\{agent_id\}/guardrails` | Update guardrail config |
| `GET` | `/v1/agents/\{agent_id\}/guardrails` | Get guardrail config |

### 14.2 Conversations

| Method | Path | Description |
|--------|------|-------------|
| `WS` | `/v1/agents/\{agent_id\}/conversation` | Open real-time conversation (WebSocket → LiveKit handshake) |
| `GET` | `/v1/agents/\{agent_id\}/conversations` | List conversations (paginated, filterable) |
| `GET` | `/v1/agents/\{agent_id\}/conversations/\{conv_id\}` | Get conversation details + transcript |
| `GET` | `/v1/agents/\{agent_id\}/conversations/\{conv_id\}/recording` | Get call recording URL (phone only) |
| `DELETE` | `/v1/agents/\{agent_id\}/conversations/\{conv_id\}` | Delete conversation (GDPR) |

**WebSocket Handshake:**
```json
{
  "connect_request": {
    "channel": "web | phone_outbound",
    "metadata": { "user_id": "...", "custom_key": "..." },
    "signed_url": "optional, widget auth"
  },
  "connect_response": {
    "conversation_id": "conv_xxx",
    "livekit_url": "wss://lk.sawtai.com",
    "livekit_token": "eyJ...",
    "room_name": "conv_xxx"
  }
}
```

### 14.3 Phone Numbers

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/v1/agents/\{agent_id\}/phone-numbers` | Provision/attach phone number |
| `GET` | `/v1/agents/\{agent_id\}/phone-numbers` | List attached numbers |
| `DELETE` | `/v1/agents/\{agent_id\}/phone-numbers/\{pn_id\}` | Release number |
| `POST` | `/v1/agents/\{agent_id\}/calls` | Initiate outbound call |
| `GET` | `/v1/agents/\{agent_id\}/calls/\{call_id\}` | Get call status |

### 14.4 Evaluation

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/v1/agents/\{agent_id\}/scenarios` | Create evaluation scenario |
| `GET` | `/v1/agents/\{agent_id\}/scenarios` | List scenarios |
| `POST` | `/v1/agents/\{agent_id\}/evaluate` | Start evaluation run |
| `GET` | `/v1/agents/\{agent_id\}/evaluations` | List evaluation runs |
| `GET` | `/v1/agents/\{agent_id\}/evaluations/\{eval_id\}` | Get evaluation results |

### 14.5 Widget

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/v1/agents/\{agent_id\}/widget/config` | Get public widget config (theme, mode) |
| `POST` | `/v1/agents/\{agent_id\}/widget/signed-url` | Generate signed URL (server-to-server, requires API key) |

**POST /v1/agents/\{agent_id\}/widget/signed-url:**
```json
{
  "request": {
    "user_metadata": { "user_id": "u_123", "account_tier": "premium" },
    "ttl_seconds": 3600,
    "conversation_metadata": { "source_page": "checkout" }
  },
  "response": {
    "signed_url": "wss://api.sawtai.com/v1/agents/ag_xxx/conversation?token=eyJ...",
    "expires_at": "2026-03-12T11:00:00Z",
    "conversation_id": "conv_xxx"
  }
}
```

### 14.6 Knowledge Base

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/v1/knowledge-bases` | Create knowledge base |
| `GET` | `/v1/knowledge-bases` | List knowledge bases |
| `DELETE` | `/v1/knowledge-bases/\{kb_id\}` | Delete knowledge base |
| `POST` | `/v1/knowledge-bases/\{kb_id\}/documents` | Upload document |
| `POST` | `/v1/knowledge-bases/\{kb_id\}/documents/url` | Add URL for crawling |
| `GET` | `/v1/knowledge-bases/\{kb_id\}/documents` | List documents |
| `DELETE` | `/v1/knowledge-bases/\{kb_id\}/documents/\{doc_id\}` | Delete document |

---

## 15. Error Handling & Resilience

### 15.1 Graceful Degradation Strategy

| Failure | Fallback |
|---|---|
| STT service timeout | Play error prompt: "أعتذر، لم أسمع ذلك بوضوح" |
| LLM provider error | Retry with fallback provider (e.g., OpenAI → Anthropic) |
| Tool webhook timeout | Respond acknowledging delay, retry in background |
| TTS service failure | Fallback to basic TTS or text-only response |
| LiveKit room failure | Re-create room, reconnect within 5 seconds |
| Knowledge base unavailable | Proceed without KB context, log degraded mode |

### 15.2 Circuit Breaker Configuration

```json
{
  "circuit_breakers": {
    "llm_gateway": { "threshold": 5, "timeout_seconds": 30, "half_open_requests": 1 },
    "stt_service": { "threshold": 3, "timeout_seconds": 20, "half_open_requests": 1 },
    "tts_service": { "threshold": 3, "timeout_seconds": 20, "half_open_requests": 1 },
    "tool_webhooks": { "threshold": 3, "timeout_seconds": 60, "per_url": true }
  }
}
```

---

## 16. Security Considerations

| Concern | Control |
|---|---|
| API Key exposure | Signed URL pattern for widget; API keys server-side only |
| System prompt leakage | Hardened prompt template with injection-resistant wrapping |
| Prompt injection | Input classifier (section 8.1) + prompt isolation markers |
| PII in conversation | Optional PII redaction in output validator |
| Recording consent | Mandatory beep/announcement for recorded calls; configurable per country |
| Data residency | Conversation history tagged with region, DynamoDB table per region |
| Tool webhook SSRF | Webhook URL allowlist validation; private IP ranges blocked |
| LLM provider keys | Stored in AWS Secrets Manager; never logged |

---

*Document ID: LLD-AGENTS-001 | Version: 1.0 | Sawt AI Platform Architecture Team*
