---
sidebar_position: 3
title: "WebSocket Protocol Design"
---

# WebSocket Protocol Design

**Project:** Sautify – Arabic AI Voice Platform  
**Version:** 1.0  
**Date:** 2026-03-12  
**Status:** Approved

---

## Table of Contents

1. [Overview](#1-overview)
2. [Connection Lifecycle](#2-connection-lifecycle)
3. [Authentication](#3-authentication)
4. [TTS WebSocket Protocol](#4-tts-websocket-protocol)
5. [STT WebSocket Protocol](#5-stt-websocket-protocol)
6. [Agent Conversation Protocol](#6-agent-conversation-protocol)
7. [Meeting Room Protocol](#7-meeting-room-protocol)
8. [Heartbeat & Keep-Alive](#8-heartbeat--keep-alive)
9. [Reconnection & Session Resumption](#9-reconnection--session-resumption)
10. [Error Handling](#10-error-handling)
11. [Rate Limiting](#11-rate-limiting)
12. [Binary vs Text Frames](#12-binary-vs-text-frames)

---

## 1. Overview

### 1.1 Why WebSocket?

HTTP request/response is well-suited for discrete operations (creating a job, fetching a resource), but several core Sautify capabilities require **real-time, bidirectional, low-latency communication** that HTTP cannot efficiently support:

| Capability | Why WebSocket is Necessary |
|---|---|
| **Real-time TTS streaming** | Audio chunks must be delivered as they are generated, not buffered. Sub-200ms time-to-first-audio is a product requirement for conversational contexts. |
| **Real-time STT streaming** | Microphone audio must flow continuously to the server; partial transcripts must stream back as speech is detected. |
| **Agent conversations** | Full-duplex audio — user speaks while agent listens; agent responds while transcription continues. HTTP polling cannot support this without unacceptable latency. |
| **Meeting rooms** | Multiple participants share audio and events simultaneously. Server-push of agent status, turn-taking, and transcript events is required. |
| **Low overhead** | WebSocket frames have 2–14 bytes of overhead vs. ~400 bytes for repeated HTTP requests. At 100ms audio chunks, this matters. |

### 1.2 WebSocket Endpoint Base

All WebSocket endpoints are served over `wss://` (WebSocket Secure):

```
wss://api.sautify.com/v1/ws/tts
wss://api.sautify.com/v1/ws/stt
wss://api.sautify.com/v1/ws/agents/{agentId}
wss://api.sautify.com/v1/ws/rooms/{roomId}
```

### 1.3 Protocol Version

The WebSocket subprotocol is negotiated using the `Sec-WebSocket-Protocol` header:

```
Sec-WebSocket-Protocol: sautify-v1
```

Clients that do not specify this header receive a `400` rejection with a JSON error body before the upgrade completes.

---

## 2. Connection Lifecycle

### 2.1 State Diagram

```mermaid
stateDiagram-v2
    [*] --> Connecting : Client initiates TCP + TLS
    Connecting --> Authenticating : WebSocket handshake complete
    Authenticating --> Ready : Auth message accepted
    Authenticating --> Closed : Auth rejected (4001/4003)
    Ready --> Active : First message sent/received
    Active --> Ready : All contexts flushed/completed
    Active --> Closing : Client sends close frame OR server initiates close
    Ready --> Closing : Client sends close frame OR idle timeout
    Closing --> Closed : Both sides confirm close handshake
    Closed --> [*]
```

### 2.2 State Descriptions

| State | Description |
|---|---|
| **Connecting** | TCP connection and TLS handshake in progress. WebSocket upgrade request sent. |
| **Authenticating** | WebSocket established. Server waits for auth credentials (if not in query params). |
| **Ready** | Authentication accepted. Connection is ready to process messages. No active streams. |
| **Active** | One or more active streams (TTS synthesis, STT transcription, agent turn) in progress. |
| **Closing** | A close frame has been sent or received. No new messages accepted. Active streams are completed or cancelled. |
| **Closed** | Both sides have completed the close handshake. Connection is terminated. |

### 2.3 Connection Flow

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Sautify WS Server

    C->>S: HTTP GET /v1/ws/tts<br/>Upgrade: websocket<br/>Sec-WebSocket-Protocol: sautify-v1

    S-->>C: HTTP 101 Switching Protocols

    Note over C,S: Connection in AUTHENTICATING state

    C->>S: {"type": "auth", "apiKey": "sawt_live_xxx"}
    S-->>C: {"type": "ready", "sessionId": "sess_abc123", "capabilities": ["tts","alignment"]}

    Note over C,S: Connection in READY state

    C->>S: {"type": "text", "contextId": "ctx_1", "text": "مرحباً"}
    S-->>C: {"type": "audio", "contextId": "ctx_1", "data": "<base64>"}
    S-->>C: {"type": "audio", "contextId": "ctx_1", "data": "<base64>"}
    S-->>C: {"type": "done", "contextId": "ctx_1"}

    Note over C,S: Back to READY state

    C->>S: Close frame (1000 Normal Closure)
    S-->>C: Close frame (1000 Normal Closure)
```

---

## 3. Authentication

### 3.1 API Key in Query Parameter (Recommended for server-side)

For server-to-server WebSocket connections, pass the API key as a query parameter during the upgrade handshake:

```
wss://api.sautify.com/v1/ws/tts?xi-api-key=sawt_live_xxxxxxxxxxxx
```

This approach avoids the round-trip of an auth message after connection and is preferred for low-latency applications.

### 3.2 Auth Message (First Message)

Alternatively, send an `auth` message as the very first message after the WebSocket handshake:

```json
{
  "type": "auth",
  "apiKey": "sawt_live_xxxxxxxxxxxx"
}
```

If authentication succeeds:

```json
{
  "type": "ready",
  "sessionId": "sess_01HZ4K9MXVW3P7QRCBN5T8GF2A",
  "capabilities": ["tts", "alignment", "multi_context"],
  "rateLimit": {
    "requestsPerMinute": 300,
    "concurrentContexts": 20
  }
}
```

If authentication fails, the server sends an error frame and immediately closes the connection with code `4001`.

### 3.3 Signed URL (For Browser Widget / Client-Side)

Browser clients must **never** hold API keys. Instead, your backend generates a signed URL token that grants time-limited WebSocket access:

**Step 1 — Your backend requests a signed URL token:**

```http
POST /v1/ws-tokens
Content-Type: application/json
xi-api-key: sawt_live_xxxx

{
  "endpoint": "tts",
  "expiresIn": 3600,
  "agentId": null,
  "allowedVoices": ["voice_ar_SA_001", "voice_ar_EG_002"]
}
```

**Step 2 — Response:**

```json
{
  "data": {
    "token": "wst_01HZ4K9MXVW3P7QRCBN5T8GF2A",
    "wsUrl": "wss://api.sautify.com/v1/ws/tts?token=wst_01HZ4K9MXVW3P7QRCBN5T8GF2A",
    "expiresAt": "2026-03-12T09:45:00Z"
  }
}
```

**Step 3 — Browser connects using the signed URL directly.**

---

## 4. TTS WebSocket Protocol

### 4.1 Overview

The TTS WebSocket allows clients to stream text and receive audio back in real time. A single connection supports **multiple independent synthesis contexts** (`contextId`), enabling parallel synthesis of different text segments without opening multiple connections.

### 4.2 Client-to-Server Messages

#### `text` — Send text for synthesis

```json
{
  "type": "text",
  "contextId": "ctx_001",
  "text": "مرحباً بك في منصة صوتيفاي",
  "voiceId": "voice_ar_SA_001",
  "modelId": "sautify-arabic-v2",
  "outputFormat": "pcm_16000",
  "voiceSettings": {
    "stability": 0.75,
    "similarityBoost": 0.85,
    "style": 0.5,
    "useSpeakerBoost": true
  },
  "language": "ar-SA"
}
```

| Field | Required | Description |
|---|---|---|
| `contextId` | Yes | Client-assigned context identifier (unique per connection) |
| `text` | Yes | Text to synthesize |
| `voiceId` | Yes | Voice to use for synthesis |
| `modelId` | No | Defaults to account's default model |
| `outputFormat` | No | Audio format (default: `mp3_44100_128`) |
| `voiceSettings` | No | Override default voice parameters |
| `language` | No | BCP-47 language tag; inferred if not provided |

#### `flush` — Signal end of text input for a context

```json
{
  "type": "flush",
  "contextId": "ctx_001"
}
```

Signals that no more text will be sent for this context. The server will finalize synthesis and send the remaining audio chunks followed by a `done` message.

#### `cancel` — Cancel an in-progress synthesis

```json
{
  "type": "cancel",
  "contextId": "ctx_001"
}
```

Server stops synthesis for this context immediately and sends a `cancelled` message.

#### `close` — Gracefully close the connection

```json
{
  "type": "close"
}
```

Equivalent to sending a WebSocket close frame with code `1000`. All active contexts are flushed before the connection closes.

### 4.3 Server-to-Client Messages

#### `audio` — Audio data chunk

Audio data is sent as **binary WebSocket frames** (not JSON with base64) for efficiency. See [Section 12](#12-binary-vs-text-frames) for framing details.

When using text frames (e.g., for debugging):

```json
{
  "type": "audio",
  "contextId": "ctx_001",
  "data": "//uQxAAAAAAAAAAAAAAAAAAAAAAAWGluZwAAAA8...",
  "encoding": "base64",
  "format": "mp3"
}
```

#### `alignment` — Word-timing data

```json
{
  "type": "alignment",
  "contextId": "ctx_001",
  "words": [
    { "word": "مرحباً", "start": 0.0,  "end": 0.45 },
    { "word": "بك",    "start": 0.5,  "end": 0.72 },
    { "word": "في",    "start": 0.78, "end": 0.92 },
    { "word": "منصة",  "start": 0.95, "end": 1.38 }
  ]
}
```

Alignment messages are interleaved with `audio` messages. They describe the timing of words in the audio chunks already sent.

#### `done` — Synthesis complete for a context

```json
{
  "type": "done",
  "contextId": "ctx_001",
  "durationMs": 2840,
  "charactersUsed": 26
}
```

#### `cancelled` — Context was cancelled

```json
{
  "type": "cancelled",
  "contextId": "ctx_001"
}
```

### 4.4 Multi-Context Flow

```mermaid
sequenceDiagram
    participant C as Client
    participant S as TTS Server

    C->>S: {"type":"text", "contextId":"ctx_A", "text":"النص الأول..."}
    C->>S: {"type":"text", "contextId":"ctx_B", "text":"النص الثاني..."}
    C->>S: {"type":"flush", "contextId":"ctx_A"}

    Note over S: Synthesizes both contexts in parallel

    S-->>C: binary audio frame [contextId=ctx_A, chunk 1]
    S-->>C: binary audio frame [contextId=ctx_B, chunk 1]
    S-->>C: binary audio frame [contextId=ctx_A, chunk 2]
    S-->>C: {"type":"done", "contextId":"ctx_A"}
    C->>S: {"type":"flush", "contextId":"ctx_B"}
    S-->>C: binary audio frame [contextId=ctx_B, chunk 2]
    S-->>C: {"type":"done", "contextId":"ctx_B"}
```

---

## 5. STT WebSocket Protocol

### 5.1 Overview

The STT WebSocket accepts a continuous stream of raw audio from the client and returns partial and final transcription results in real time. This is designed for live microphone input.

### 5.2 Connection Setup

The client sends a JSON configuration message immediately after authentication:

```json
{
  "type": "config",
  "language": "ar-SA",
  "encoding": "pcm_s16le",
  "sampleRate": 16000,
  "channels": 1,
  "enableDiarization": false,
  "enablePunctuation": true,
  "dialectDetection": true
}
```

| Field | Default | Description |
|---|---|---|
| `language` | `ar` (auto) | BCP-47 tag; use `ar` for automatic dialect detection |
| `encoding` | `pcm_s16le` | Audio encoding (see Section 12) |
| `sampleRate` | `16000` | Input sample rate in Hz |
| `channels` | `1` | Must be 1 (mono) |
| `enableDiarization` | `false` | Speaker diarization (who said what) |
| `enablePunctuation` | `true` | Auto-insert punctuation |
| `dialectDetection` | `true` | Detect Arabic dialect automatically |

### 5.3 Client-to-Server: Audio Frames

After sending the `config` message, the client sends **raw binary audio frames** continuously:

```
[binary frame: 3200 bytes of PCM 16kHz 16-bit mono audio = 100ms of audio]
[binary frame: 3200 bytes]
[binary frame: 3200 bytes]
...
```

Recommended chunk size: **100ms** (3,200 bytes at 16kHz 16-bit mono). Chunks as small as 20ms and as large as 500ms are accepted.

To signal end of audio stream:

```json
{
  "type": "end_of_stream"
}
```

### 5.4 Server-to-Client Messages

#### `partial` — Interim transcription result

```json
{
  "type": "partial",
  "text": "مرحباً كيف",
  "confidence": 0.72,
  "dialect": "gulf"
}
```

Partial results are low-latency but may change as more audio is received. Suitable for live display but not for final processing.

#### `final` — Final transcription for an utterance

```json
{
  "type": "final",
  "text": "مرحباً، كيف حالك اليوم؟",
  "confidence": 0.96,
  "dialect": "gulf",
  "language": "ar-SA",
  "words": [
    { "word": "مرحباً",  "start": 0.00, "end": 0.50, "confidence": 0.98 },
    { "word": "كيف",    "start": 0.65, "end": 0.90, "confidence": 0.97 },
    { "word": "حالك",   "start": 0.90, "end": 1.20, "confidence": 0.95 },
    { "word": "اليوم",  "start": 1.25, "end": 1.70, "confidence": 0.96 }
  ],
  "utteranceId": "utt_01HZ4K9"
}
```

#### `utterance_end` — End of a detected utterance

```json
{
  "type": "utterance_end",
  "utteranceId": "utt_01HZ4K9",
  "durationMs": 1800
}
```

Emitted when the Voice Activity Detector (VAD) determines the speaker has finished an utterance (silence detected).

#### `transcription_complete` — All audio processed

Emitted after `end_of_stream` and all remaining audio has been transcribed:

```json
{
  "type": "transcription_complete",
  "totalUtterances": 3,
  "totalCharacters": 142,
  "durationMs": 12400
}
```

---

## 6. Agent Conversation Protocol

### 6.1 Overview

The Agent WebSocket enables **real-time voice conversations** with a Sautify AI agent. Audio is fully bidirectional: the client streams microphone audio while the server streams agent speech back simultaneously.

### 6.2 Connection URL

```
wss://api.sautify.com/v1/ws/agents/{agentId}?xi-api-key=sawt_live_xxx
```

### 6.3 Client-to-Server Messages

#### `join` — Initiate a conversation session

```json
{
  "type": "join",
  "sessionId": null,
  "metadata": {
    "userId": "user_xyz",
    "language": "ar-SA",
    "context": "customer_support"
  }
}
```

Set `sessionId` to resume a previous session (see Section 9).

#### Audio Frames — Microphone Input

After joining, the client continuously sends **binary audio frames** (PCM 16kHz 16-bit mono). Audio should be sent even during silence; VAD runs server-side.

#### `mute` / `unmute` — Control mic state

```json
{ "type": "mute" }
{ "type": "unmute" }
```

#### `interrupt` — Interrupt agent speech

```json
{ "type": "interrupt" }
```

Immediately stops the agent's current speech and cancels any queued audio.

#### `end` — End the conversation

```json
{ "type": "end" }
```

### 6.4 Server-to-Client Messages

#### `session_started` — Session initialized

```json
{
  "type": "session_started",
  "sessionId": "sess_01HZ4K9MXVW3P7QRCBN5T8GF2A",
  "agentName": "Layla — Customer Support",
  "language": "ar-SA"
}
```

#### `agent_speaking` — Agent starts/stops speech

```json
{ "type": "agent_speaking",  "speaking": true  }
{ "type": "agent_speaking",  "speaking": false }
```

#### `user_speaking` — VAD detected user speech

```json
{ "type": "user_speaking", "speaking": true  }
{ "type": "user_speaking", "speaking": false }
```

#### Binary audio frames — Agent TTS audio

The agent's synthesized speech is delivered as binary audio frames (Opus 24kHz or PCM 16kHz depending on negotiated format).

#### `transcript` — Conversation transcript event

```json
{
  "type": "transcript",
  "role": "user",
  "text": "أريد الاستفسار عن حسابي",
  "confidence": 0.95,
  "utteranceId": "utt_01"
}
```

```json
{
  "type": "transcript",
  "role": "agent",
  "text": "بالتأكيد، يسعدني مساعدتك. ما هو رقم حسابك؟",
  "utteranceId": "utt_02"
}
```

#### `tool_called` — Agent invoked a tool/function

```json
{
  "type": "tool_called",
  "toolName": "lookup_account",
  "toolCallId": "tc_01HZ4K9",
  "inputs": { "accountNumber": "SA1234567890" },
  "status": "executing"
}
```

#### `tool_result` — Tool execution completed

```json
{
  "type": "tool_result",
  "toolCallId": "tc_01HZ4K9",
  "status": "success",
  "outputs": { "balance": 5240.00, "currency": "SAR" }
}
```

#### `session_ended` — Conversation complete

```json
{
  "type": "session_ended",
  "sessionId": "sess_01HZ4K9MXVW3P7QRCBN5T8GF2A",
  "durationMs": 124000,
  "turns": 8,
  "reason": "user_ended"
}
```

---

## 7. Meeting Room Protocol

### 7.1 Overview

Meeting rooms host multi-participant sessions where one or more AI agents are active participants. The protocol is built on top of **LiveKit** for WebRTC media transport, with Sautify's WebSocket layer providing agent control events, turn-taking signals, transcripts, and topic management.

### 7.2 Connection

```
wss://api.sautify.com/v1/ws/rooms/{roomId}?token=lk_token_xxx
```

The `token` is a LiveKit access token issued by the Sautify backend. It encodes room permissions and participant identity.

### 7.3 Join Message

```json
{
  "type": "join",
  "participantId": "user_xyz",
  "displayName": "أحمد محمد",
  "role": "host",
  "language": "ar-SA",
  "capabilities": ["audio", "text"]
}
```

### 7.4 Server-to-Client Events

#### `participant_joined` / `participant_left`

```json
{
  "type": "participant_joined",
  "participantId": "agent_layla",
  "displayName": "ليلى",
  "role": "agent",
  "language": "ar-SA"
}
```

#### `agent_status`

```json
{
  "type": "agent_status",
  "agentId": "agent_layla",
  "status": "listening",
  "listeningTo": "user_xyz"
}
```

Possible statuses: `idle`, `listening`, `thinking`, `speaking`, `muted`.

#### `turn_started` / `turn_ended` — Turn-taking events

```json
{
  "type": "turn_started",
  "participantId": "user_xyz",
  "turnId": "turn_01"
}
```

```json
{
  "type": "turn_ended",
  "participantId": "user_xyz",
  "turnId": "turn_01",
  "durationMs": 4200
}
```

#### `transcript` — Live transcript events

```json
{
  "type": "transcript",
  "participantId": "user_xyz",
  "turnId": "turn_01",
  "text": "هل يمكنك شرح الخطوات بالتفصيل؟",
  "isFinal": true,
  "language": "ar-SA",
  "dialect": "gulf",
  "timestamp": "2026-03-12T08:45:12Z"
}
```

#### `topic_change` — Agent detected topic shift

```json
{
  "type": "topic_change",
  "previousTopic": "account_inquiry",
  "newTopic": "technical_support",
  "confidence": 0.88,
  "suggestedAgent": "agent_tech_support_01"
}
```

#### `room_closed`

```json
{
  "type": "room_closed",
  "reason": "host_ended",
  "durationMs": 3600000
}
```

### 7.5 Client-to-Server Control Messages

```json
{ "type": "raise_hand" }
{ "type": "lower_hand" }
{ "type": "mute_participant", "participantId": "user_abc" }
{ "type": "invite_agent", "agentId": "agent_translator_ar_en" }
{ "type": "remove_agent", "agentId": "agent_layla" }
{ "type": "change_topic", "topic": "billing_support" }
{ "type": "end_room" }
```

---

## 8. Heartbeat & Keep-Alive

### 8.1 Ping/Pong Protocol

The WebSocket standard defines `ping` and `pong` control frames (opcodes `0x9` and `0xA`). Sautify uses these at the protocol level to detect dead connections.

**Server behavior:**
- Sends a `ping` frame every **30 seconds** on all idle connections
- Expects a `pong` response within **10 seconds**
- Terminates the connection with close code `1001` (Going Away) if no pong is received

**Client behavior:**
- Must respond to server `ping` frames with a `pong` frame immediately
- May also send its own `ping` frames; server will respond with `pong`

### 8.2 Application-Level Heartbeat

In addition to protocol-level ping/pong, clients may send application-level heartbeats. This is useful in environments where ping/pong frames are not visible to the application layer (e.g., some browser WebSocket implementations):

```json
{ "type": "ping", "timestamp": 1741786800 }
```

Server responds:

```json
{ "type": "pong", "timestamp": 1741786800, "serverTime": 1741786800123 }
```

### 8.3 Idle Timeout

A connection with no messages (including no audio frames) for **90 seconds** is terminated by the server with close code `1001`. Clients should send heartbeat pings at least every 30 seconds during periods of low activity.

---

## 9. Reconnection & Session Resumption

### 9.1 Client Reconnection Strategy

Network interruptions are expected, especially in mobile and browser environments. Clients should implement **exponential backoff with jitter**:

```
attempt 1: wait 0.5s  + jitter(0–0.5s)
attempt 2: wait 1.0s  + jitter(0–1.0s)
attempt 3: wait 2.0s  + jitter(0–2.0s)
attempt 4: wait 4.0s  + jitter(0–4.0s)
attempt 5: wait 8.0s  + jitter(0–8.0s)
attempt 6+: wait 30.0s + jitter(0–10.0s)
```

Stop retrying after **10 consecutive failures** and surface an error to the user.

Do **not** reconnect if the server closed with:
- `4001` — authentication failure (reconnect will fail again)
- `4003` — forbidden (reconnect will fail again)
- `4008` — account suspended

### 9.2 Session Resumption

For Agent Conversation sessions, a `sessionId` is issued by the server upon `session_started`. If the connection drops unexpectedly, the client can resume the session:

```json
{
  "type": "join",
  "sessionId": "sess_01HZ4K9MXVW3P7QRCBN5T8GF2A",
  "metadata": { "userId": "user_xyz" }
}
```

**Session resumption behavior:**
- Session state is preserved on the server for **5 minutes** after disconnection
- The server replays the last few agent utterances that the client may have missed
- The conversation continues from where it left off
- After 5 minutes, the session expires and a new session is started automatically

### 9.3 STT Reconnection

STT streams do not support resumption. On reconnection, the client must send a new `config` message and restart audio streaming. Any partial transcript from the previous connection is discarded.

---

## 10. Error Handling

### 10.1 Error Message Frame

When a non-fatal error occurs during a session, the server sends an error message frame:

```json
{
  "type": "error",
  "code": "voice_not_found",
  "message": "The specified voice ID does not exist or is not accessible.",
  "contextId": "ctx_001",
  "requestId": "req_01HZ4K9MXVW3P7QRCBN5T8GF2A",
  "fatal": false
}
```

| Field | Description |
|---|---|
| `code` | Machine-readable snake_case error code |
| `message` | Human-readable description |
| `contextId` | Affected context (TTS only), if applicable |
| `requestId` | For correlation with server logs |
| `fatal` | If `true`, the connection will be closed immediately after this message |

### 10.2 WebSocket Close Codes

| Code | Meaning | Client Action |
|---|---|---|
| `1000` | Normal closure | Clean exit, no retry needed |
| `1001` | Going away (server restart / idle timeout) | Reconnect with backoff |
| `1002` | Protocol error | Log, do not retry |
| `1003` | Unsupported data | Log, do not retry |
| `1008` | Policy violation | Log, do not retry |
| `1011` | Server internal error | Retry with backoff |
| `4001` | Unauthorized — invalid or missing credentials | Do not retry, re-authenticate |
| `4002` | Auth timeout — auth not received within 5 seconds | Retry immediately |
| `4003` | Forbidden — insufficient scope | Do not retry |
| `4004` | Not found — agent or room not found | Do not retry |
| `4008` | Account suspended | Do not retry, contact support |
| `4029` | Rate limit — too many connections | Retry with backoff |
| `4503` | Service unavailable | Retry with backoff |

### 10.3 Fatal vs Non-Fatal Errors

**Fatal errors** (e.g., auth failure, unsupported protocol) close the connection. **Non-fatal errors** (e.g., invalid contextId, voice not found) only affect the specific context or operation and allow the session to continue.

```mermaid
flowchart TD
    A[Server detects error] --> B{Fatal?}
    B -->|Yes| C[Send error frame with fatal=true]
    C --> D[Send close frame with appropriate code]
    D --> E[Close connection]
    B -->|No| F[Send error frame with fatal=false]
    F --> G[Continue session]
    G --> H[Affected context marked as failed]
```

---

## 11. Rate Limiting

### 11.1 Per-Connection Message Rate

| Plan | Max messages/second | Max binary frames/second |
|---|---|---|
| Free | 5 | 20 |
| Starter | 20 | 100 |
| Professional | 100 | 500 |
| Enterprise | Custom | Custom |

Exceeding the message rate results in a non-fatal error:

```json
{
  "type": "error",
  "code": "message_rate_limit",
  "message": "Message rate limit exceeded. Slow down.",
  "fatal": false
}
```

### 11.2 Maximum Concurrent Connections

| Plan | Concurrent WS connections |
|---|---|
| Free | 2 |
| Starter | 5 |
| Professional | 20 |
| Enterprise | Custom |

Attempting to open a connection beyond the limit returns an HTTP `429` during the WebSocket upgrade, before the connection is established.

### 11.3 TTS Character Budget

Character consumption is tracked per WebSocket session and per billing period. When the character budget is exhausted:

```json
{
  "type": "error",
  "code": "character_limit_exceeded",
  "message": "Monthly character quota exhausted. Upgrade your plan or wait for the next billing period.",
  "fatal": true
}
```

---

## 12. Binary vs Text Frames

### 12.1 Decision Rule

| Data Type | Frame Type | Reason |
|---|---|---|
| Control messages (auth, config, flush, etc.) | **Text (UTF-8 JSON)** | Human-readable, structured, easy to debug |
| TTS output audio | **Binary** | 50%+ size reduction vs. base64; lower latency |
| STT input audio | **Binary** | Same as above |
| Agent TTS audio | **Binary** | Same as above |
| Alignment data | **Text (JSON)** | Small size; structured data |
| Error frames | **Text (JSON)** | Must be readable even in error scenarios |

### 12.2 Binary Frame Structure for Audio

TTS audio binary frames use a **lightweight custom header** so the receiver can identify the context without parsing JSON:

```
Byte layout:
[0]     : Frame type (0x01 = TTS audio, 0x02 = agent audio)
[1-4]   : Context ID length (uint32 big-endian)
[5–N]   : Context ID (UTF-8 string)
[N+1–M] : Raw audio data
```

Example for a TTS frame with contextId `ctx_001`:

```
01                   # frame type: TTS audio
00 00 00 07          # context ID length: 7 bytes
63 74 78 5F 30 30 31 # "ctx_001"
<raw audio bytes>    # rest of frame
```

For STT input, there is no header — the entire binary frame is raw audio data, since there is only one audio stream per connection.

### 12.3 Audio Encoding Formats

| Format | Token | Sample Rate | Bit Depth | Use Case |
|---|---|---|---|---|
| PCM (little-endian signed 16-bit) | `pcm_s16le` | 16000 Hz | 16-bit | STT input; low-latency TTS |
| PCM | `pcm_s16le_44100` | 44100 Hz | 16-bit | High-quality TTS output |
| MP3 | `mp3_44100_128` | 44100 Hz | VBR ~128kbps | General-purpose TTS output |
| Opus (in WebM) | `opus_24000` | 24000 Hz | VBR | Browser agent conversations |
| Opus (raw) | `opus_16000` | 16000 Hz | VBR | Mobile apps, bandwidth-limited |

Clients request the desired output format in the `config` or `text` message. If the requested format is unsupported, the server falls back to `pcm_s16le` and sends a non-fatal error indicating the format change.

---

*End of WebSocket Protocol Design*
