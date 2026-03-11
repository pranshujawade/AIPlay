---
sidebar_position: 2
title: "Text-to-Speech Service"
---

# TTS Service Low-Level Design (LLD)

**Document ID:** LLD-TTS-001  
**Version:** 1.0  
**Status:** Draft  
**Date:** 2026-03-11  
**Author:** Platform Architecture Team  

---

## 1. Document References

| Document | ID | Version | Description |
|----------|-----|---------|-------------|
| High-Level Design | HLD-SawtAI-001 | 1.2 | System-wide architecture |
| ADR-002 | ADR-002 | 1.0 | API Gateway (Kong) selection |
| ADR-003 | ADR-003 | 1.0 | Model Serving (Triton) selection |
| ADR-005 | ADR-005 | 1.0 | TTS Model Selection |
| Voice Registry LLD | LLD-VR-001 | 1.0 | Voice management service |

---

## 2. Service Architecture

### 2.1 Component Diagram

```mermaid
graph TB
    subgraph "Client Layer"
        CLIENT[Client Applications]
        AGENT[Agent Pipeline]
    end

    subgraph "Kong Gateway (ADR-002)"
        KONG[Kong API Gateway]
        RATE[Rate Limiter]
        AUTH[JWT Validation]
    end

    subgraph "TTS Service (EKS)"
        subgraph "FastAPI Application"
            API[API Router]
            VAL[Input Validator]
            CACHE[Cache Middleware]
            METRICS[Metrics Collector]
        end

        subgraph "Core Services"
            VRP[Voice Resolution Pipeline]
            MRP[Model Router]
            PRE[Arabic Preprocessor]
            PD[Dictionary Service]
            STREAM[Stream Manager]
            WS[WebSocket Handler]
        end

        subgraph "Model Clients"
            TC[Triton Client]
            BATCH[Request Batcher]
            POOL[Connection Pool]
        end

        subgraph "Post-Processing"
            FFMPEG[FFmpeg Converter]
            ASSEMBLY[Audio Assembly]
        end
    end

    subgraph "Triton Inference Server (ADR-003)"
        TRITON[Triton Server]
        MODELS[Model Ensemble]
    end

    subgraph "External Services"
        REDIS[(Redis Cache)]
        REGISTRY[Voice Registry]
        KAFKA[Kafka Event Bus]
        G2P[G2P Service]
    end

    CLIENT -->|HTTP/REST| KONG
    AGENT -->|WebSocket| KONG
    KONG --> RATE --> AUTH --> API

    API --> VAL --> VRP
    VRP -->|Lookup| REGISTRY
    VRP --> MRP
    MRP --> TC
    TC -->|gRPC| TRITON
    TRITON --> MODELS

    VAL --> PRE
    PRE -->|Diacritization| G2P
    PD -->|Phoneme Overrides| PRE

    API --> STREAM
    STREAM --> BATCH --> TC
    BATCH --> POOL

    TC --> ASSEMBLY --> FFMPEG
    FFMPEG -->|Output Formats| API

    API --> CACHE --> REDIS
    API --> METRICS --> KAFKA

    WS -->|Binary Frames| AGENT
    WS -->|JSON Control| AGENT
```

### 2.2 Service Boundaries

| Component | Responsibility | Technology |
|-----------|---------------|------------|
| API Router | Route requests to appropriate handlers | FastAPI |
| Voice Resolution | Resolve voice_id to model config | HTTP Client |
| Model Router | Route to correct model tier | Internal logic |
| Triton Client | Communicate with inference server | Triton Python Client |
| Stream Manager | Handle chunked streaming | Async generators |
| WebSocket Handler | WS connection lifecycle | FastAPI WebSocket |
| Audio Converter | Format conversion | FFmpeg Python bindings |
| Cache Layer | Redis operations | Redis-py |

---

## 3. Endpoint Design

### 3.1 POST /v1/text-to-speech/\{voice_id\}

Full audio generation with synchronous response.

**Request Schema:**
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "TTSRequest",
  "type": "object",
  "required": ["text"],
  "properties": {
    "text": {
      "type": "string",
      "minLength": 1,
      "maxLength": 5000,
      "description": "Text to synthesize"
    },
    "output_format": {
      "type": "string",
      "enum": ["mp3_44100_128", "mp3_44100_64", "pcm_16000", "pcm_22050", "pcm_24000", "opus_48000", "wav_22050"],
      "default": "mp3_44100_128"
    },
    "speed": {
      "type": "number",
      "minimum": 0.5,
      "maximum": 2.0,
      "default": 1.0,
      "description": "Speech speed multiplier"
    },
    "seed": {
      "type": "integer",
      "description": "Random seed for reproducible generation"
    },
    "pronunciation_locales": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": ["ar-SA", "ar-AE", "ar-EG", "ar-MA", "ar-IQ"]
      },
      "description": "Preferred pronunciation variants"
    },
    "apply_diacritics": {
      "type": "boolean",
      "default": true,
      "description": "Auto-apply diacritics if missing"
    }
  }
}
```

**Response Schema (200 OK):**
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "TTSResponse",
  "type": "object",
  "required": ["audio_base64", "format", "duration_seconds", "characters_used"],
  "properties": {
    "audio_base64": {
      "type": "string",
      "description": "Base64-encoded audio data"
    },
    "format": {
      "type": "string",
      "enum": ["mp3", "pcm", "opus", "wav"]
    },
    "sample_rate": {
      "type": "integer",
      "enum": [16000, 22050, 24000, 44100, 48000]
    },
    "duration_seconds": {
      "type": "number",
      "description": "Audio duration in seconds"
    },
    "characters_used": {
      "type": "integer",
      "description": "Character count for billing"
    },
    "request_id": {
      "type": "string",
      "format": "uuid",
      "description": "Unique request identifier"
    },
    "voice_used": {
      "type": "object",
      "properties": {
        "voice_id": { "type": "string" },
        "voice_name": { "type": "string" },
        "model_tier": { "type": "string", "enum": ["standard", "turbo", "flash", "multilingual"] }
      }
    }
  }
}
```

**Error Responses:**
```json
{
  "400": {
    "code": "INVALID_TEXT",
    "message": "Text contains unsupported characters",
    "details": { "position": 45, "character": "X" }
  },
  "404": {
    "code": "VOICE_NOT_FOUND",
    "message": "Voice ID 'xyz' not found"
  },
  "429": {
    "code": "RATE_LIMITED",
    "message": "Rate limit exceeded",
    "retry_after": 30
  },
  "503": {
    "code": "MODEL_UNAVAILABLE",
    "message": "TTS model temporarily unavailable"
  }
}
```

### 3.2 POST /v1/text-to-speech/\{voice_id\}/stream

Chunked HTTP streaming for low-latency playback.

**Request Schema:** Same as synchronous endpoint.

**Response:** `Content-Type: audio/mp3` (or requested format) with chunked transfer encoding.

**Headers:**
```
X-Request-ID: <uuid>
X-Chunk-Count: <number>
X-First-Chunk-Latency-Ms: <milliseconds>
```

### 3.3 POST /v1/text-to-speech/\{voice_id\}/with-timestamps

Full generation with word-level timing information.

**Request Schema:** Same as synchronous endpoint, plus:
```json
{
  "timestamp_granularity": {
    "type": "string",
    "enum": ["word", "phoneme"],
    "default": "word"
  }
}
```

**Response Schema:**
```json
{
  "audio_base64": "<base64>",
  "format": "mp3",
  "duration_seconds": 12.5,
  "characters_used": 150,
  "request_id": "<uuid>",
  "alignment": {
    "characters": [
      {
        "char": "",
        "start_time": 0.0,
        "end_time": 0.15
      }
    ],
    "words": [
      {
        "word": "",
        "start_time": 0.0,
        "end_time": 0.45,
        "char_start": 0,
        "char_end": 4
      }
    ]
  }
}
```

### 3.4 WS /v1/text-to-speech/\{voice_id\}/stream-input

WebSocket endpoint for streaming text input and receiving audio chunks.

**Connection URL:**
```
wss://api.sawt.ai/v1/text-to-speech/{voice_id}/stream-input?format=pcm_16000&speed=1.0
```

**Client → Server Message Types:**

```json
// Initialize stream
{
  "type": "init",
  "request_id": "<uuid>",
  "settings": {
    "output_format": "pcm_16000",
    "speed": 1.0,
    "apply_diacritics": true
  }
}

// Send text chunk
{
  "type": "text",
  "text": "  ",
  "sequence_number": 1,
  "is_final": false
}

// Flush/complete
{
  "type": "flush",
  "sequence_number": 5
}

// Ping/keepalive
{
  "type": "ping",
  "timestamp": 1710153600
}
```

**Server → Client Message Types:**

```json
// Initialization acknowledgment
{
  "type": "init_ack",
  "request_id": "<uuid>",
  "voice_info": {
    "voice_id": "layla-v1",
    "model_tier": "turbo"
  }
}

// Audio chunk (binary frame, not JSON)
// Metadata sent as JSON control frame:
{
  "type": "audio_metadata",
  "sequence_number": 1,
  "byte_length": 4096,
  "duration_ms": 250
}

// Generation status
{
  "type": "status",
  "sequence_number": 1,
  "state": "generating",
  "queue_depth": 0
}

// Error
{
  "type": "error",
  "code": "INVALID_TEXT",
  "message": "Text chunk contains invalid characters",
  "sequence_number": 3
}

// Pong
{
  "type": "pong",
  "timestamp": 1710153600
}

// Stream complete
{
  "type": "complete",
  "total_duration_ms": 5000,
  "total_characters": 100
}
```

### 3.5 WS /v1/text-to-speech/\{voice_id\}/stream-input/multi-context

Multi-context WebSocket for agent pipeline integration. Supports multiple concurrent text streams.

**Additional Query Parameters:**
```
?context_count=3&format=pcm_16000
```

**Extended Message Types:**

```json
// Context-specific text
{
  "type": "text",
  "context_id": "ctx_001",
  "text": "  ",
  "sequence_number": 1,
  "priority": 1,
  "is_final": false
}

// Context management
{
  "type": "create_context",
  "context_id": "ctx_002",
  "settings": {
    "speed": 1.2
  }
}

{
  "type": "close_context",
  "context_id": "ctx_001"
}

// Context-specific audio metadata
{
  "type": "audio_metadata",
  "context_id": "ctx_001",
  "sequence_number": 1,
  "byte_length": 4096
}
```

---

## 4. Voice Resolution Pipeline

### 4.1 Resolution Flow

```mermaid
sequenceDiagram
    participant Client
    participant API as API Router
    participant VRP as Voice Resolution
    participant REG as Voice Registry
    participant CACHE as Redis Cache
    participant MRP as Model Router

    Client->>API: POST /v1/tts/{voice_id}
    API->>VRP: resolve_voice(voice_id)

    VRP->>CACHE: GET voice:{voice_id}
    alt Cache Hit
        CACHE-->>VRP: Cached voice config
    else Cache Miss
        VRP->>REG: GET /v1/voices/{voice_id}
        REG-->>VRP: Voice metadata
        VRP->>CACHE: SET voice:{voice_id} (TTL=5min)
    end

    VRP->>VRP: Validate voice status
    alt Voice Disabled
        VRP-->>API: VoiceNotAvailableError
    else Voice Deprecated
        VRP->>VRP: Apply deprecation mapping
    end

    VRP->>MRP: get_model_config(voice_config)
    MRP-->>VRP: Model tier, inference params
    VRP-->>API: ResolvedVoiceContext

    Note over VRP: Context includes:<br/>- voice_embedding<br/>- model_name<br/>- inference_params<br/>- output_settings<br/>- pronunciation_dict_id
```

### 4.2 Voice Context Structure

```python
@dataclass
class ResolvedVoiceContext:
    voice_id: str
    voice_name: str
    status: VoiceStatus  # active, deprecated, disabled
    
    # Model configuration
    model_tier: ModelTier  # standard, turbo, flash, multilingual
    model_name: str  # triton model name
    model_version: str
    
    # Voice embedding/reference
    speaker_embedding: Optional[np.ndarray]
    reference_audio_url: Optional[str]
    
    # Inference parameters
    inference_params: Dict[str, Any]  # temperature, top_p, etc.
    speed_range: Tuple[float, float]
    
    # Audio settings
    default_format: AudioFormat
    supported_formats: List[AudioFormat]
    
    # Pronunciation
    pronunciation_dict_id: Optional[str]
    default_locale: str  # ar-SA, ar-AE, etc.
    
    # Metadata
    character_quota: Optional[int]
    rate_limit_tier: str
```

---

## 5. Model Routing

### 5.1 Model Tier Definitions

| Tier | Model | Use Case | Latency | Quality |
|------|-------|----------|---------|---------|
| flash | Lightweight TTS | IVR, notifications | <50ms | Good |
| turbo | Balanced TTS | Real-time apps | <100ms | Very Good |
| standard | Full TTS | Content creation | <500ms | Excellent |
| multilingual | Universal TTS | Multi-language | <300ms | Excellent |

### 5.2 Routing Logic

```python
class ModelRouter:
    def route_request(
        self,
        voice_context: ResolvedVoiceContext,
        request_params: TTSRequest
    ) -> ModelEndpoint:
        
        # Priority 1: Explicit tier override
        if request_params.model_tier:
            tier = request_params.model_tier
        
        # Priority 2: Voice default tier
        else:
            tier = voice_context.model_tier
        
        # Priority 3: Latency-based auto-selection
        if request_params.latency_target_ms:
            tier = self._select_by_latency(
                request_params.latency_target_ms
            )
        
        # Get model configuration for tier
        model_config = self._get_model_config(tier)
        
        # Check model availability
        if not self._is_model_available(model_config.name):
            # Fallback to next available tier
            model_config = self._get_fallback_model(tier)
        
        return ModelEndpoint(
            name=model_config.name,
            version=model_config.version,
            inference_params=self._merge_params(
                model_config.default_params,
                voice_context.inference_params,
                request_params.inference_overrides
            )
        )
```

### 5.3 Triton Model Configuration

```protobuf
// config.pbtxt for ensemble model
name: "tts_arabic_ensemble"
platform: "ensemble"
max_batch_size: 8

input [
  {
    name: "TEXT"
    data_type: TYPE_STRING
    dims: [1]
  },
  {
    name: "SPEAKER_EMBEDDING"
    data_type: TYPE_FP32
    dims: [256]
  },
  {
    name: "SPEED"
    data_type: TYPE_FP32
    dims: [1]
  }
]

output [
  {
    name: "AUDIO"
    data_type: TYPE_FP32
    dims: [-1]
  },
  {
    name: "AUDIO_LENGTH"
    data_type: TYPE_INT32
    dims: [1]
  }
]

ensemble_scheduling {
  step [
    {
      model_name: "text_preprocessor"
      model_version: -1
      input_map { key: "TEXT" value: "TEXT" }
      output_map { key: "PROCESSED_TEXT" value: "processed_text" }
    },
    {
      model_name: "tts_arabic_v1"
      model_version: -1
      input_map { key: "TEXT" value: "processed_text" }
      input_map { key: "SPEAKER" value: "SPEAKER_EMBEDDING" }
      input_map { key: "SPEED" value: "SPEED" }
      output_map { key: "AUDIO" value: "AUDIO" }
      output_map { key: "LENGTH" value: "AUDIO_LENGTH" }
    }
  ]
}
```

---

## 6. Streaming Implementation

### 6.1 Sequence Diagram

```mermaid
sequenceDiagram
    participant Client
    participant API as FastAPI Stream Handler
    participant TM as Text Chunker
    participant QM as Queue Manager
    participant INF as Inference Workers
    participant TC as Triton Client
    participant TRITON as Triton Server
    participant AS as Audio Assembly
    participant AC as Audio Converter

    Client->>API: POST /stream (text)
    API->>TM: chunk_text(text, max_chunk_chars=100)

    loop For each text chunk
        TM->>TM: Find natural break point
        TM->>QM: enqueue(chunk, priority=sequence)
    end

    par Concurrent Inference
        loop Worker Pool
            QM->>INF: dequeue()
            INF->>TC: infer(chunk, async=true)
            TC->>TRITON: gRPC streaming inference
            TRITON-->>TC: audio_chunk (as available)
            TC-->>INF: audio_chunk
            INF->>AS: submit(sequence_num, audio_chunk)
        end
    and Audio Assembly
        loop Ordered Delivery
            AS->>AS: Wait for next sequence
            AS->>AC: convert_format(chunk, target_format)
            AC-->>AS: converted_chunk
            AS->>API: yield chunk
            API->>Client: HTTP chunk
        end
    end

    API->>Client: EOF
```

### 6.2 Target Latency Breakdown

| Stage | Target | Description |
|-------|--------|-------------|
| Request parsing | <5ms | JSON validation, auth check |
| Voice resolution | <10ms | Cache hit path |
| Text preprocessing | <15ms | Diacritization, normalization |
| First chunk inference | <50ms | Model inference start |
| Audio conversion | <10ms | Format conversion |
| Network overhead | <10ms | TLS, HTTP framing |
| **Total TTFB** | **<100ms** | Time to first byte |

### 6.3 Chunking Strategy

```python
class TextChunker:
    """Intelligent text chunking for streaming TTS."""
    
    # Natural break points in Arabic (in priority order)
    BREAK_POINTS = [
        '\n\n',      # Paragraph break
        '. ',        # Sentence end
        '، ',       # Arabic comma
        ' ',         # Word boundary
        ''           # Character (fallback)
    ]
    
    def chunk_text(
        self,
        text: str,
        max_chunk_chars: int = 100,
        target_chunk_duration_ms: int = 500
    ) -> List[TextChunk]:
        """
        Chunk text at natural boundaries for streaming.
        
        Strategy:
        1. Target ~500ms of audio per chunk (optimal playback buffer)
        2. Break at natural linguistic boundaries
        3. Respect max character limit for latency
        """
        chunks = []
        remaining = text
        
        while remaining:
            chunk_text = self._extract_chunk(
                remaining,
                max_chunk_chars
            )
            
            chunks.append(TextChunk(
                text=chunk_text,
                sequence_number=len(chunks),
                estimated_duration_ms=self._estimate_duration(
                    chunk_text
                )
            ))
            
            remaining = remaining[len(chunk_text):].lstrip()
        
        return chunks
    
    def _extract_chunk(
        self,
        text: str,
        max_chars: int
    ) -> str:
        """Extract chunk at natural boundary."""
        if len(text) <= max_chars:
            return text
        
        search_window = text[:max_chars]
        
        for break_point in self.BREAK_POINTS:
            idx = search_window.rfind(break_point)
            if idx > max_chars * 0.5:  # At least 50% of max
                return text[:idx + len(break_point)]
        
        # Fallback: hard break at max_chars
        return text[:max_chars]
```

---

## 7. WebSocket Protocol

### 7.1 Connection Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Connecting: Client connects
    Connecting --> Authenticating: TLS handshake
    Authenticating --> Initializing: JWT valid
    Authenticating --> Closed: Auth failed
    
    Initializing --> Streaming: init_ack sent
    Initializing --> Closed: Init error
    
    Streaming --> Streaming: text/audio exchange
    Streaming --> Paused: Client pause
    Paused --> Streaming: Client resume
    
    Streaming --> Closing: Client close
    Streaming --> Closing: Server close
    Streaming --> Error: Protocol error
    
    Error --> Closing: Error handled
    Closing --> Closed: Cleanup complete
    Closed --> [*]
```

### 7.2 Message Frame Specification

| Frame Type | Direction | Format | Content |
|------------|-----------|--------|---------|
| Control | C→S, S→C | JSON | Commands, status, errors |
| Text Input | C→S | JSON | Text chunks to synthesize |
| Audio Output | S→C | Binary | Raw audio bytes |
| Heartbeat | C→S, S→C | JSON | Ping/pong keepalive |

### 7.3 Heartbeat & Reconnection

```python
class WebSocketManager:
    HEARTBEAT_INTERVAL_SECONDS = 30
    HEARTBEAT_TIMEOUT_SECONDS = 10
    MAX_MISSED_HEARTBEATS = 2
    
    async def heartbeat_loop(self, ws: WebSocket):
        """Maintain connection liveness."""
        missed_heartbeats = 0
        
        while ws.state == WebSocketState.CONNECTED:
            try:
                # Send ping
                await ws.send_json({
                    "type": "ping",
                    "timestamp": time.time()
                })
                
                # Wait for pong with timeout
                response = await asyncio.wait_for(
                    ws.receive_json(),
                    timeout=self.HEARTBEAT_TIMEOUT_SECONDS
                )
                
                if response.get("type") == "pong":
                    missed_heartbeats = 0
                    latency_ms = (time.time() - response["timestamp"]) * 1000
                    self.metrics.record_heartbeat_latency(latency_ms)
                else:
                    missed_heartbeats += 1
                    
            except asyncio.TimeoutError:
                missed_heartbeats += 1
                
            if missed_heartbeats >= self.MAX_MISSED_HEARTBEATS:
                await self.close_connection(
                    ws,
                    code=1001,
                    reason="Heartbeat timeout"
                )
                break
            
            await asyncio.sleep(self.HEARTBEAT_INTERVAL_SECONDS)
```

### 7.4 Error Codes

| Code | WebSocket Close Code | Description | Retryable |
|------|---------------------|-------------|-----------|
| INVALID_TEXT | 1008 | Malformed or unsupported text | Yes |
| VOICE_NOT_FOUND | 1008 | Voice ID invalid | No |
| RATE_LIMITED | 1008 | Too many requests | Yes |
| MODEL_UNAVAILABLE | 1011 | TTS model down | Yes |
| CONTEXT_LIMIT_EXCEEDED | 1008 | Too many contexts in multi-context | No |
| SEQUENCE_ERROR | 1008 | Out-of-order sequence numbers | Yes |
| TIMEOUT | 1001 | Generation timeout | Yes |
| INTERNAL_ERROR | 1011 | Unexpected server error | Yes |

---

## 8. Audio Format Conversion

### 8.1 FFmpeg Integration

```python
import ffmpeg

class AudioConverter:
    """FFmpeg-based audio format conversion."""
    
    FORMAT_CONFIGS = {
        "mp3_44100_128": {
            "codec": "libmp3lame",
            "sample_rate": 44100,
            "bitrate": "128k",
            "channels": 1
        },
        "mp3_44100_64": {
            "codec": "libmp3lame",
            "sample_rate": 44100,
            "bitrate": "64k",
            "channels": 1
        },
        "pcm_16000": {
            "codec": "pcm_s16le",
            "sample_rate": 16000,
            "channels": 1
        },
        "pcm_22050": {
            "codec": "pcm_s16le",
            "sample_rate": 22050,
            "channels": 1
        },
        "pcm_24000": {
            "codec": "pcm_s16le",
            "sample_rate": 24000,
            "channels": 1
        },
        "opus_48000": {
            "codec": "libopus",
            "sample_rate": 48000,
            "bitrate": "128k",
            "channels": 1
        },
        "wav_22050": {
            "codec": "pcm_s16le",
            "sample_rate": 22050,
            "channels": 1
        }
    }
    
    async def convert(
        self,
        audio_data: np.ndarray,
        source_sample_rate: int,
        target_format: str
    ) -> bytes:
        """Convert audio to target format."""
        config = self.FORMAT_CONFIGS[target_format]
        
        # Create FFmpeg process
        process = await asyncio.create_subprocess_exec(
            "ffmpeg",
            "-f", "f32le",           # Input format: float32
            "-ar", str(source_sample_rate),
            "-ac", "1",
            "-i", "-",              # Read from stdin
            "-f", self._get_container_format(target_format),
            "-c:a", config["codec"],
            "-ar", str(config["sample_rate"]),
            "-ac", str(config["channels"]),
            *("-b:a", config["bitrate"]) if "bitrate" in config else (),
            "-",                     # Write to stdout
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
        
        # Write input audio
        stdout, stderr = await process.communicate(
            input=audio_data.tobytes()
        )
        
        if process.returncode != 0:
            raise AudioConversionError(stderr.decode())
        
        return stdout
```

### 8.2 Format Selection Guide

| Use Case | Recommended Format | Rationale |
|----------|-------------------|-----------|
| Web playback | mp3_44100_128 | Universal compatibility |
| Mobile apps | opus_48000 | Efficient, good quality |
| Telephony | pcm_16000 | 8kHz Nyquist, low latency |
| IVR systems | pcm_8000 | G.711 compatible |
| Archival | wav_22050 | Lossless, standard rate |
| Real-time streaming | pcm_16000 | Minimal decoding overhead |

---

## 9. Caching Strategy

### 9.1 Cache Key Design

```python
class TTSCache:
    """Redis-backed TTS result caching."""
    
    def generate_cache_key(
        self,
        voice_id: str,
        text: str,
        output_format: str,
        speed: float,
        pronunciation_dict_hash: Optional[str]
    ) -> str:
        """
        Generate deterministic cache key.
        
        Key format: tts:{voice_id}:{content_hash}:{params_hash}
        """
        # Normalize text for consistent hashing
        normalized_text = self._normalize_text(text)
        
        # Content hash (SHA-256 of normalized text)
        content_hash = hashlib.sha256(
            normalized_text.encode('utf-8')
        ).hexdigest()[:16]
        
        # Parameters hash
        params = f"{output_format}:{speed:.2f}:{pronunciation_dict_hash or ''}"
        params_hash = hashlib.sha256(
            params.encode('utf-8')
        ).hexdigest()[:8]
        
        return f"tts:{voice_id}:{content_hash}:{params_hash}"
    
    def _normalize_text(self, text: str) -> str:
        """Normalize text for cache key consistency."""
        # Unicode normalization
        normalized = unicodedata.normalize('NFC', text)
        
        # Strip extra whitespace
        normalized = ' '.join(normalized.split())
        
        # Case normalization (for Latin script in mixed content)
        normalized = normalized.lower()
        
        return normalized
```

### 9.2 Cache Configuration

```yaml
# Cache tiers
cache:
  # L1: In-memory (per-pod)
  local:
    enabled: true
    max_size_mb: 100
    ttl_seconds: 60
    
  # L2: Redis cluster
  redis:
    enabled: true
    ttl_seconds: 86400  # 24 hours
    max_entry_size_mb: 5
    
  # Cacheable criteria
  eligibility:
    min_text_length: 10
    max_text_length: 200
    max_cache_size_mb: 1
    excluded_patterns:
      - "\\d{4,}"  # Don't cache long numbers
      - "[A-Z]{10,}"  # Don't cache long uppercase strings
```

### 9.3 Cache Invalidation

| Event | Action |
|-------|--------|
| Voice model update | Invalidate all keys for voice_id |
| Pronunciation dictionary update | Invalidate by dict hash prefix |
| Scheduled cleanup | LRU eviction based on TTL |
| Manual purge | Admin API for emergency invalidation |

---

## 10. Arabic Text Preprocessing

### 10.1 Preprocessing Pipeline

```mermaid
flowchart LR
    INPUT[Raw Text Input]
    NORM[Unicode Normalization]
    ARABIZI[Arabizi Detection]
    TRANS[Arabizi Transliteration]
    DIAC[Diacritization]
    G2P[G2P Conversion]
    DICT[Pronunciation Dictionary]
    OUT[Phoneme Sequence]
    
    INPUT --> NORM --> ARABIZI
    ARABIZI -->|Is Arabizi| TRANS --> DIAC
    ARABIZI -->|Is Arabic| DIAC
    DIAC --> G2P --> DICT --> OUT
```

### 10.2 Arabizi Detection

```python
class ArabiziDetector:
    """Detect and transliterate Arabizi (Latinized Arabic)."""
    
    # Common Arabizi patterns
    ARABIZI_PATTERNS = [
        r'\b[aeiou][^aeiou]{1,3}[aeiou]\b',  # Simple CVC pattern
        r'\b(sh|ch|kh|gh|th|dh|ph)\w+',      # Common digraphs
        r'\b[2-9]\w*',                        # Numbers as letters
        r'(7|3|5|6|9|2|4|8)',                  # Arabic letter substitutes
    ]
    
    def detect(self, text: str) -> float:
        """
        Returns confidence score (0-1) that text is Arabizi.
        """
        scores = []
        
        for pattern in self.ARABIZI_PATTERNS:
            matches = len(re.findall(pattern, text, re.IGNORECASE))
            scores.append(min(matches / len(text.split()), 1.0))
        
        # Weighted average
        return sum(scores) / len(scores)
    
    def transliterate(self, text: str) -> str:
        """Convert Arabizi to Arabic script."""
        mapping = {
            '2': '',
            '3': '',
            '4': '',
            '5': '',
            '6': '',
            '7': '',
            '8': '',
            '9': '',
            'sh': '',
            'ch': '',
            'kh': '',
            'gh': '',
            'th': '',
            'dh': '',
        }
        
        result = text.lower()
        for latin, arabic in mapping.items():
            result = result.replace(latin, arabic)
        
        return result
```

### 10.3 Diacritization

```python
class DiacritizationService:
    """Arabic text diacritization (Tashkeel)."""
    
    def __init__(self, triton_client: TritonClient):
        self.model_name = "arabic_diacritizer"
        self.triton = triton_client
    
    async def diacritize(
        self,
        text: str,
        method: DiacritizationMethod = DiacritizationMethod.AUTO
    ) -> str:
        """
        Add diacritical marks to Arabic text.
        
        Methods:
        - AUTO: Detect if needed, apply if missing
        - FORCE: Always apply diacritization
        - SKIP: Never apply (assume input has marks)
        """
        if method == DiacritizationMethod.SKIP:
            return text
        
        if method == DiacritizationMethod.AUTO:
            if self._has_diacritics(text):
                return text
        
        # Call diacritization model
        result = await self.triton.infer(
            model_name=self.model_name,
            inputs={"text": text}
        )
        
        return result["diacritized_text"]
    
    def _has_diacritics(self, text: str) -> bool:
        """Check if text already contains diacritics."""
        diacritic_range = range(0x064B, 0x065F)
        return any(ord(c) in diacritic_range for c in text)
```

---

## 11. Pronunciation Dictionary Application

### 11.1 Dictionary Lookup Flow

```python
class PronunciationDictionary:
    """Custom phoneme overrides for TTS."""
    
    def apply_overrides(
        self,
        text: str,
        dictionary_id: str,
        phoneme_sequence: List[Phoneme]
    ) -> List[Phoneme]:
        """
        Apply custom pronunciations from dictionary.
        
        Strategy:
        1. Tokenize text into words
        2. Look up each word in dictionary
        3. Replace phonemes for matched words
        4. Preserve timing/prosody markers
        """
        dictionary = self._load_dictionary(dictionary_id)
        
        words = self._tokenize(text)
        result = []
        phoneme_idx = 0
        
        for word in words:
            if word in dictionary:
                # Use custom pronunciation
                custom_phonemes = dictionary[word]
                result.extend(custom_phonemes)
                
                # Skip original phonemes for this word
                phoneme_idx += self._count_phonemes_for_word(
                    phoneme_sequence, phoneme_idx
                )
            else:
                # Use original phonemes
                word_phonemes = self._extract_word_phonemes(
                    phoneme_sequence, phoneme_idx, word
                )
                result.extend(word_phonemes)
                phoneme_idx += len(word_phonemes)
        
        return result
    
    def _load_dictionary(self, dictionary_id: str) -> Dict[str, List[Phoneme]]:
        """Load dictionary from cache or registry."""
        cache_key = f"dict:{dictionary_id}"
        
        cached = self.redis.get(cache_key)
        if cached:
            return json.loads(cached)
        
        # Fetch from Voice Registry
        dictionary = self.registry.get_pronunciation_dictionary(dictionary_id)
        
        # Cache for 5 minutes
        self.redis.setex(
            cache_key,
            timedelta(minutes=5),
            json.dumps(dictionary)
        )
        
        return dictionary
```

---

## 12. Metering Integration

### 12.1 Event Schema

```json
{
  "event_type": "tts.request.completed",
  "timestamp": "2026-03-11T10:30:00Z",
  "request_id": "550e8400-e29b-41d4-a716-446655440000",
  "organization_id": "org_12345",
  "user_id": "user_67890",
  "voice_id": "layla-v1",
  "model_tier": "turbo",
  "metrics": {
    "characters_processed": 150,
    "characters_billed": 150,
    "audio_duration_seconds": 12.5,
    "latency_ms": {
      "total": 450,
      "ttfb": 85,
      "inference": 300,
      "conversion": 65
    }
  },
  "cache_hit": false,
  "streaming": false
}
```

### 12.2 Billing Calculation

```python
class MeteringService:
    """Emit metering events to Kafka."""
    
    def calculate_character_count(
        self,
        text: str,
        exclude_diacritics: bool = True
    ) -> int:
        """
        Calculate billable character count.
        
        Rules:
        - Base count: Unicode characters
        - Exclude combining diacritics (if exclude_diacritics=True)
        - Exclude whitespace
        - Count Arabic, Latin, and numeric characters
        """
        if exclude_diacritics:
            # Remove combining diacritical marks
            text = ''.join(
                c for c in text
                if not (0x064B <= ord(c) <= 0x065F)
            )
        
        # Remove whitespace
        text = ''.join(c for c in text if not c.isspace())
        
        return len(text)
    
    async def emit_event(self, event: MeteringEvent):
        """Send metering event to Kafka."""
        await self.kafka_producer.send(
            topic="metering.tts.events",
            key=event.organization_id,
            value=event.to_json()
        )
```

---

## 13. Error Handling

### 13.1 Error Categories

```python
class TTSError(Exception):
    """Base TTS error."""
    def __init__(
        self,
        code: str,
        message: str,
        status_code: int,
        retryable: bool = False
    ):
        self.code = code
        self.message = message
        self.status_code = status_code
        self.retryable = retryable

class VoiceNotFoundError(TTSError):
    def __init__(self, voice_id: str):
        super().__init__(
            code="VOICE_NOT_FOUND",
            message=f"Voice '{voice_id}' not found",
            status_code=404,
            retryable=False
        )

class ModelUnavailableError(TTSError):
    def __init__(self, model_name: str):
        super().__init__(
            code="MODEL_UNAVAILABLE",
            message=f"Model '{model_name}' is currently unavailable",
            status_code=503,
            retryable=True
        )

class TimeoutError(TTSError):
    def __init__(self, timeout_seconds: float):
        super().__init__(
            code="TIMEOUT",
            message=f"Request timed out after {timeout_seconds}s",
            status_code=504,
            retryable=True
        )
```

### 13.2 Timeout Handling

```python
class TimeoutManager:
    """Manage request timeouts with graceful degradation."""
    
    DEFAULT_TIMEOUTS = {
        "voice_resolution": 5.0,
        "text_preprocessing": 10.0,
        "model_inference": 30.0,
        "audio_conversion": 10.0,
        "total_request": 60.0
    }
    
    async def execute_with_timeout(
        self,
        coro: Coroutine,
        timeout_name: str,
        fallback: Optional[Callable] = None
    ):
        """Execute coroutine with timeout."""
        timeout = self.DEFAULT_TIMEOUTS[timeout_name]
        
        try:
            return await asyncio.wait_for(coro, timeout=timeout)
        except asyncio.TimeoutError:
            if fallback:
                return await fallback()
            raise TimeoutError(timeout)
```

---

## 14. Performance Optimization

### 14.1 Connection Pooling

```python
class TritonConnectionPool:
    """Manage Triton gRPC connections."""
    
    def __init__(
        self,
        triton_url: str,
        max_connections: int = 10,
        max_idle_seconds: int = 300
    ):
        self.triton_url = triton_url
        self.max_connections = max_connections
        self.max_idle_seconds = max_idle_seconds
        
        self._pool: asyncio.Queue = asyncio.Queue(maxsize=max_connections)
        self._in_use: Set[grpc.Channel] = set()
        self._lock = asyncio.Lock()
    
    async def acquire(self) -> grpc.Channel:
        """Acquire connection from pool."""
        async with self._lock:
            if not self._pool.empty():
                channel = await self._pool.get()
                if self._is_healthy(channel):
                    self._in_use.add(channel)
                    return channel
            
            # Create new connection
            channel = grpc.aio.insecure_channel(self.triton_url)
            self._in_use.add(channel)
            return channel
    
    async def release(self, channel: grpc.Channel):
        """Return connection to pool."""
        async with self._lock:
            self._in_use.discard(channel)
            
            if len(self._pool._queue) < self.max_connections:
                await self._pool.put(channel)
            else:
                await channel.close()
```

### 14.2 Request Batching

```python
class RequestBatcher:
    """Batch TTS requests for efficient inference."""
    
    def __init__(
        self,
        max_batch_size: int = 8,
        max_wait_ms: int = 50
    ):
        self.max_batch_size = max_batch_size
        self.max_wait_ms = max_wait_ms
        self._queue: List[BatchItem] = []
        self._lock = asyncio.Lock()
        self._flush_event = asyncio.Event()
    
    async def submit(
        self,
        request: TTSRequest,
        voice_context: ResolvedVoiceContext
    ) -> asyncio.Future:
        """Submit request to batch queue."""
        future = asyncio.Future()
        
        async with self._lock:
            self._queue.append(BatchItem(
                request=request,
                voice_context=voice_context,
                future=future,
                submitted_at=time.time()
            ))
            
            if len(self._queue) >= self.max_batch_size:
                self._flush_event.set()
        
        return future
    
    async def batch_loop(self):
        """Process batches continuously."""
        while True:
            await asyncio.wait_for(
                self._flush_event.wait(),
                timeout=self.max_wait_ms / 1000
            )
            
            async with self._lock:
                batch = self._queue[:self.max_batch_size]
                self._queue = self._queue[self.max_batch_size:]
                self._flush_event.clear()
            
            if batch:
                await self._process_batch(batch)
```

### 14.3 Warm Model Cache

```python
class ModelWarmer:
    """Keep models warm to avoid cold start latency."""
    
    def __init__(self, triton_client: TritonClient):
        self.triton = triton_client
        self.warm_models: Set[str] = set()
    
    async def warm_model(self, model_name: str):
        """Send warmup inference request."""
        if model_name in self.warm_models:
            return
        
        # Send dummy inference
        await self.triton.infer(
            model_name=model_name,
            inputs={
                "TEXT": ["  "],
                "SPEAKER": [np.zeros(256)],
                "SPEED": [1.0]
            }
        )
        
        self.warm_models.add(model_name)
    
    async def keep_warm_loop(self, models: List[str]):
        """Periodically warmup models."""
        while True:
            for model in models:
                try:
                    await self.warm_model(model)
                except Exception as e:
                    logger.warning(f"Failed to warm {model}: {e}")
            
            await asyncio.sleep(60)  # Warm every minute
```

---

## 15. Deployment Configuration

### 15.1 Kubernetes Resources

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: tts-service
  namespace: sawt-ai
spec:
  replicas: 3
  selector:
    matchLabels:
      app: tts-service
  template:
    metadata:
      labels:
        app: tts-service
    spec:
      containers:
      - name: tts-api
        image: sawt-ai/tts-service:v1.0.0
        ports:
        - containerPort: 8000
        env:
        - name: TRITON_SERVER_URL
          value: "triton-inference.sawt-ai.svc.cluster.local:8001"
        - name: REDIS_URL
          value: "redis-cluster.sawt-ai.svc.cluster.local:6379"
        - name: MAX_CONCURRENT_STREAMS
          value: "100"
        resources:
          requests:
            memory: "512Mi"
            cpu: "500m"
          limits:
            memory: "2Gi"
            cpu: "2000m"
        livenessProbe:
          httpGet:
            path: /health/live
            port: 8000
          initialDelaySeconds: 10
          periodSeconds: 10
        readinessProbe:
          httpGet:
            path: /health/ready
            port: 8000
          initialDelaySeconds: 5
          periodSeconds: 5
```

### 15.2 Scaling Configuration

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: tts-service-hpa
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: tts-service
  minReplicas: 3
  maxReplicas: 20
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 70
  - type: Pods
    pods:
      metric:
        name: active_websocket_connections
      target:
        type: AverageValue
        averageValue: "50"
  behavior:
    scaleUp:
      stabilizationWindowSeconds: 60
      policies:
      - type: Percent
        value: 100
        periodSeconds: 60
    scaleDown:
      stabilizationWindowSeconds: 300
      policies:
      - type: Percent
        value: 10
        periodSeconds: 60
```

---

## 16. Monitoring & Observability

### 16.1 Key Metrics

| Metric | Type | Description | Alert Threshold |
|--------|------|-------------|-----------------|
| tts_request_duration | Histogram | End-to-end request latency | p99 > 500ms |
| tts_ttfb_duration | Histogram | Time to first byte | p99 > 100ms |
| tts_inference_duration | Histogram | Model inference time | p99 > 300ms |
| tts_active_connections | Gauge | Current WebSocket connections | > 1000 |
| tts_cache_hit_ratio | Gauge | Cache hit percentage | < 0.3 |
| tts_errors_total | Counter | Error count by type | rate > 0.01 |
| tts_batch_size | Histogram | Inference batch sizes | avg < 4 |

### 16.2 Distributed Tracing

```python
from opentelemetry import trace

tracer = trace.get_tracer("tts-service")

async def synthesize(request: TTSRequest):
    with tracer.start_as_current_span("tts.synthesize") as span:
        span.set_attribute("voice.id", request.voice_id)
        span.set_attribute("text.length", len(request.text))
        
        with tracer.start_span("voice_resolution"):
            voice_context = await resolve_voice(request.voice_id)
        
        with tracer.start_span("text_preprocessing"):
            processed = await preprocess(request.text)
        
        with tracer.start_span("model_inference"):
            audio = await infer(processed, voice_context)
        
        span.set_attribute("audio.duration_ms", len(audio) / 22.05)
```

---

## 17. Appendix

### 17.1 Glossary

| Term | Definition |
|------|------------|
| TTFB | Time To First Byte - latency from request to first audio chunk |
| Triton | NVIDIA Triton Inference Server for model serving |
| Arabizi | Arabic written using Latin script and numbers |
| Diacritization | Adding vowel marks (Tashkeel) to Arabic text |
| G2P | Grapheme-to-Phoneme conversion |

### 17.2 Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-03-11 | Platform Team | Initial LLD |

---

**END OF DOCUMENT**
