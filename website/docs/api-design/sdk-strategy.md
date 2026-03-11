---
sidebar_position: 4
title: "SDK Strategy"
---

# SDK Strategy

**Document:** SDK Strategy  
**Version:** 1.0.0  
**Platform:** Sawt AI  
**Related:** ADR-006 (Fern SDK Generation Decision), [API Specification Overview](./api-specification-overview.md)  
**Last Updated:** 2026-03-12  

---

## Table of Contents

1. [SDK Philosophy](#1-sdk-philosophy)
2. [SDK Generation Pipeline](#2-sdk-generation-pipeline)
3. [Target SDKs](#3-target-sdks)
4. [SDK Architecture](#4-sdk-architecture)
5. [Streaming Support](#5-streaming-support)
6. [Agent SDK](#6-agent-sdk)
7. [Meeting SDK](#7-meeting-sdk)
8. [Error Handling](#8-error-handling)
9. [Authentication](#9-authentication)
10. [Code Examples](#10-code-examples)
11. [Versioning](#11-versioning)
12. [Documentation](#12-documentation)

---

## 1. SDK Philosophy

The Sawt AI SDK strategy is built on four core principles:

### 1.1 Auto-Generated from OpenAPI

All SDKs are generated from the canonical OpenAPI 3.1 specification, not hand-authored. This guarantees that every SDK is always in sync with the API and eliminates the drift that inevitably occurs with manually maintained client libraries. We use **Fern** (see ADR-006) as our SDK generation layer because it produces idiomatic, production-quality code—not just thin HTTP wrappers—and handles complex patterns like streaming, WebSocket management, and typed errors natively.

The source of truth is always the OpenAPI spec. Any new endpoint or schema change flows automatically to all SDKs through the CI/CD pipeline.

### 1.2 Idiomatic Per Language

Generated code must feel native to each language ecosystem:

- **Python**: Uses `dataclasses`, `typing`, `httpx` for async, `rich` for CLI
- **TypeScript**: Fully typed with `strict` mode, `fetch`-based, ESM + CJS dual output
- **Swift**: Conforms to `Codable`, `async/await` with `URLSession`
- **Kotlin**: Coroutines, `data class`, `kotlinx.serialization`
- **Flutter/Dart**: `pub.dev` conventions, `http` package, `Stream<T>`
- **React**: Custom hooks (`useTTS`, `useAgent`, `useMeeting`), context providers
- **.NET**: `HttpClient`, `IAsyncEnumerable<T>`, nullable reference types

### 1.3 Streaming-First

Audio streaming and real-time communication are the primary value of the Sawt AI platform—not secondary features. Every SDK is designed with streaming as a first-class citizen:

- Streaming audio is returned as iterable/async-iterable, not buffers
- WebSocket connections are managed objects with lifecycle methods
- Backpressure handling is built into the stream abstractions
- Reconnect logic is automatic for persistent connections

### 1.4 Async Support

All SDK methods support both synchronous and asynchronous patterns where the language supports it. Python provides both `SawtAI` (sync) and `AsyncSawtAI` (async) clients. TypeScript is async-first via `Promise` and `AsyncIterator`. Languages with only async paradigms (Dart, Kotlin coroutines) use their native patterns.

---

## 2. SDK Generation Pipeline

The following diagram describes the CI/CD pipeline that produces and publishes all SDKs from the OpenAPI specification.

```mermaid
flowchart TD
    A[API Codebase\nFastAPI Route Definitions] -->|pydantic-to-openapi| B[OpenAPI 3.1 Spec\nopenapi.yaml]
    B -->|spec-validate\nspectral lint| C{Spec Valid?}
    C -- No --> D[Fail CI\nPost lint errors to PR]
    C -- Yes --> E[Fern Generator\nfern generate --all]
    
    E --> F1[Python SDK]
    E --> F2[TypeScript SDK]
    E --> F3[React SDK]
    E --> F4[React Native SDK]
    E --> F5[Swift SDK]
    E --> F6[Kotlin SDK]
    E --> F7[Flutter SDK]
    E --> F8[.NET SDK]

    F1 --> G1[SDK Unit Tests\npytest]
    F2 --> G2[SDK Unit Tests\nvitest]
    F3 --> G3[Component Tests\ntesting-library]
    F4 --> G4[Integration Tests]
    F5 --> G5[XCTest]
    F6 --> G6[JUnit]
    F7 --> G7[flutter test]
    F8 --> G8[xUnit]

    G1 --> H{All Tests Pass?}
    G2 --> H
    G3 --> H
    G4 --> H
    G5 --> H
    G6 --> H
    G7 --> H
    G8 --> H

    H -- No --> I[Fail CI\nNotify SDK team]
    H -- Yes --> J{Branch = main\nAND semver tag?}
    J -- No --> K[Publish to\nDev/Staging Registry]
    J -- Yes --> L[Publish to\nProduction Registries]

    L --> M1[PyPI\nsawt-ai]
    L --> M2[npm\n@sawt-ai/sdk]
    L --> M3[npm\n@sawt-ai/react]
    L --> M4[npm\n@sawt-ai/react-native]
    L --> M5[Swift Package Index\nSawtAI-Swift]
    L --> M6[Maven Central\nai.sawt:sawt-sdk]
    L --> M7[pub.dev\nsawt_ai]
    L --> M8[NuGet\nSawtAI.Client]

    L --> N[Generate Docs\nfern generate --docs]
    N --> O[Publish to\ndocs.sawt.ai]
```

### 2.1 CI/CD Automation

The pipeline is triggered on:
- **Pull Requests**: Validate spec, run SDK generation, run tests — no publish
- **Merge to `main`**: Validate, generate, test, publish to staging
- **Semver Git Tag** (e.g., `v1.4.0`): Full pipeline including production publish and docs update

The Fern generator runs in a dedicated Docker container pinned to a specific Fern version to ensure reproducibility. Fern generator version updates are treated as dependency upgrades and require explicit PR approval.

---

## 3. Target SDKs

| Language / Framework | Package Name          | Registry          | Minimum Runtime          | Tier       |
|----------------------|-----------------------|-------------------|--------------------------|------------|
| Python               | `sawt-ai`             | PyPI              | Python 3.9+              | Official   |
| TypeScript / Node    | `@sawt-ai/sdk`        | npm               | Node 18+, Bun, Deno      | Official   |
| React                | `@sawt-ai/react`      | npm               | React 18+                | Official   |
| React Native         | `@sawt-ai/react-native`| npm              | React Native 0.72+       | Official   |
| Swift                | `SawtAI`              | Swift Package Index| Swift 5.9+, iOS 16+     | Official   |
| Kotlin               | `ai.sawt:sawt-sdk`    | Maven Central     | Kotlin 1.9+, JVM 17+     | Official   |
| Flutter / Dart       | `sawt_ai`             | pub.dev           | Dart 3.2+, Flutter 3.16+ | Official   |
| .NET / C#            | `SawtAI.Client`       | NuGet             | .NET 8+                  | Community  |

> **Note:** The .NET SDK is community-maintained. Sawt AI provides the OpenAPI spec and test suite but does not own the publish pipeline. For enterprise .NET support, contact enterprise@sawt.ai.

---

## 4. SDK Architecture

### 4.1 Client Class

Every SDK exposes a top-level client class as the main entry point.

```
SawtAI (or AsyncSawtAI)
├── .tts          → TextToSpeechResource
├── .stt          → SpeechToTextResource
├── .voices       → VoicesResource
├── .dicts        → PronunciationDictionariesResource
├── .audio        → AudioProcessingResource
├── .dubbing      → DubbingResource
├── .agents       → AgentsResource
│   ├── .conversations
│   ├── .phone
│   └── .evaluations
├── .meetings     → MeetingRoomsResource
├── .workspaces   → WorkspacesResource
├── .apiKeys      → ApiKeysResource
├── .billing      → BillingResource
├── .webhooks     → WebhooksResource
└── .analytics    → UsageAnalyticsResource
```

### 4.2 Resource Namespaces

Each resource namespace maps directly to an API resource group:

| Namespace            | Covers                                        |
|----------------------|-----------------------------------------------|
| `client.tts`         | Text-to-speech generation and streaming       |
| `client.stt`         | Speech transcription and streaming            |
| `client.voices`      | Voice management, cloning, design             |
| `client.agents`      | Agent CRUD, tools, knowledge base, guardrails |
| `client.meetings`    | Meeting room management and participation     |
| `client.audio`       | Voice changer, isolator, sound effects        |
| `client.billing`     | Usage, plans, invoices, payment methods       |
| `client.analytics`   | Usage analytics and reporting                 |

### 4.3 Sync and Async Variants

**Python (both variants available):**

```python
# Synchronous client
from sawt_ai import SawtAI
client = SawtAI(api_key="...")
audio = client.tts.generate(text="Hello", voice_id="...")

# Asynchronous client
from sawt_ai import AsyncSawtAI
async def main():
    client = AsyncSawtAI(api_key="...")
    audio = await client.tts.generate(text="Hello", voice_id="...")
```

**TypeScript (async-first with sync option for non-streaming calls):**

```typescript
import { SawtAI } from "@sawt-ai/sdk";
const client = new SawtAI({ apiKey: "..." });
const audio = await client.tts.generate({ text: "Hello", voiceId: "..." });
```

---

## 5. Streaming Support

### 5.1 Iterator / Generator Pattern

Streaming responses are exposed as iterables/async-iterables rather than requiring callback registration. This allows `for`/`async for` loop consumption and natural backpressure.

**Python — streaming TTS:**

```python
async with client.tts.stream(text="Hello world", voice_id="abc123") as stream:
    async for chunk in stream:
        audio_player.write(chunk)
```

**TypeScript — streaming TTS:**

```typescript
const stream = await client.tts.stream({ text: "Hello world", voiceId: "abc123" });
for await (const chunk of stream) {
  audioPlayer.write(chunk);
}
```

### 5.2 WebSocket Management

WebSocket connections are encapsulated in managed connection objects that handle:

- **Connection lifecycle**: `open()`, `close()`, `reconnect()`
- **Automatic reconnection**: Exponential backoff with configurable max retries
- **Heartbeat / keepalive**: Transparent ping/pong management
- **Event dispatch**: Typed event objects dispatched via callbacks or async queues
- **Error recovery**: Reconnect on transient network errors, propagate fatal errors

**Python — WebSocket TTS stream input:**

```python
ws = client.tts.stream_input(voice_id="abc123")
await ws.connect()

await ws.send_text("Hello, this is streamed text.")
await ws.send_text(" And here is more.")
await ws.flush()

async for audio_chunk in ws.audio_stream():
    audio_player.write(audio_chunk)

await ws.close()
```

**Python — context manager pattern:**

```python
async with client.tts.stream_input(voice_id="abc123") as ws:
    await ws.send_text("Hello from context manager.")
    await ws.flush()
    async for chunk in ws.audio_stream():
        audio_player.write(chunk)
```

---

## 6. Agent SDK

### 6.1 Conversation Class

The `AgentConversation` class wraps the WebSocket conversation endpoint with a high-level interface for building voice agent integrations.

```python
class AgentConversation:
    def connect(self) -> None: ...
    def disconnect(self) -> None: ...
    def send_audio(self, pcm_data: bytes) -> None: ...
    def interrupt(self) -> None: ...
    def end_call(self) -> None: ...

    # Event callbacks
    on_agent_response: Callable[[str], None]
    on_user_transcript: Callable[[str], None]
    on_tool_call: Callable[[ToolCallEvent], None]
    on_tool_result: Callable[[ToolResultEvent], None]
    on_conversation_end: Callable[[str], None]
    on_error: Callable[[Exception], None]

    # Audio output stream
    def audio_stream(self) -> AsyncIterator[bytes]: ...
```

### 6.2 Audio Interface

The SDK provides a cross-platform `AudioInterface` abstraction that handles microphone capture and speaker playback, so developers can build voice agents without managing audio I/O directly.

```python
from sawt_ai.audio import DefaultAudioInterface

interface = DefaultAudioInterface(
    input_sample_rate=16000,
    output_sample_rate=24000,
    input_channels=1,
)

conversation = client.agents.conversation(
    agent_id="agent_xyz",
    audio_interface=interface,
)

await conversation.start_session()
```

### 6.3 Client Tools Registration

Register Python or TypeScript functions as callable tools that the agent can invoke during a conversation. The SDK serializes parameters, calls the function, and returns results to the agent—all transparently.

```python
@conversation.tool("get_weather")
async def get_weather(city: str, unit: str = "celsius") -> dict:
    """Get current weather for a city."""
    return await weather_api.fetch(city=city, unit=unit)

await conversation.start_session()
```

### 6.4 Event Callbacks

```typescript
// TypeScript Agent Conversation
const conversation = await client.agents.startConversation({
  agentId: "agent_xyz",
  callbacks: {
    onAgentResponse: (text) => console.log("Agent:", text),
    onUserTranscript: (text) => console.log("User:", text),
    onToolCall: (event) => console.log("Tool called:", event.toolName),
    onConversationEnd: (reason) => console.log("Ended:", reason),
  },
});

conversation.sendAudio(microphoneStream);
```

---

## 7. Meeting SDK

### 7.1 Meeting Room Class

The `MeetingRoom` class manages the full lifecycle of a meeting room session.

```python
class MeetingRoom:
    room_id: str
    status: Literal["scheduled", "active", "ended"]

    async def start(self) -> None: ...
    async def join(self, audio_interface: AudioInterface) -> MeetingSession: ...
    async def end(self) -> None: ...
    async def get_transcript(self) -> Transcript: ...
    async def get_analytics(self) -> MeetingAnalytics: ...
```

### 7.2 Join, Leave, and Audio Controls

```python
# Join a meeting
session = await room.join(audio_interface=DefaultAudioInterface())

# Control audio
await session.mute()
await session.unmute()
await session.set_volume(0.8)

# Leave the meeting
await session.leave()
```

### 7.3 Event Stream

The meeting session emits a typed event stream that applications can consume:

```python
async for event in session.events():
    if isinstance(event, ParticipantJoinedEvent):
        print(f"{event.name} joined")
    elif isinstance(event, AgentSpeakingEvent):
        print(f"Agent {event.agent_id}: {event.text}")
    elif isinstance(event, TranscriptUpdateEvent):
        print(f"[{event.speaker}] {event.text}")
    elif isinstance(event, MeetingEndedEvent):
        break
```

### 7.4 Transcript Listener

Subscribe to live transcript updates during a session:

```typescript
session.onTranscript((update) => {
  appendToSubtitleOverlay({
    speaker: update.speaker,
    text: update.text,
    timestamp: update.timestamp,
  });
});
```

### 7.5 React Meeting Hook

```tsx
import { useMeeting } from "@sawt-ai/react";

function MeetingRoom({ roomId }: { roomId: string }) {
  const { join, leave, mute, unmute, isMuted, participants, transcript } =
    useMeeting(roomId);

  return (
    <div>
      <button onClick={join}>Join</button>
      <button onClick={isMuted ? unmute : mute}>
        {isMuted ? "Unmute" : "Mute"}
      </button>
      <TranscriptView entries={transcript} />
      <ParticipantList participants={participants} />
    </div>
  );
}
```

---

## 8. Error Handling

### 8.1 Typed Exception Hierarchy

All SDKs expose a typed exception hierarchy. Catching the base `SawtAIError` handles all errors; catching subtypes allows targeted handling.

```
SawtAIError (base)
├── AuthenticationError       # 401 — Invalid or missing API key
├── AuthorizationError        # 403 — Insufficient scopes for the operation
├── NotFoundError             # 404 — Resource not found
├── RateLimitError            # 429 — Rate limit exceeded (includes retry_after)
├── QuotaExceededError        # 402 — Character or usage quota exhausted
├── ValidationError           # 422 — Request body validation failed (includes field errors)
├── ServerError               # 500/502/503 — Internal server errors
├── TimeoutError              # Network timeout during request
├── StreamError               # Error during audio stream processing
└── WebSocketError            # WebSocket connection or protocol error
```

### 8.2 Typed Error Objects

Each error type carries structured fields:

```python
except RateLimitError as e:
    print(e.status_code)      # 429
    print(e.retry_after)      # seconds until rate limit resets
    print(e.limit)            # requests allowed per window
    print(e.request_id)       # X-Request-Id for debugging

except ValidationError as e:
    for field_error in e.errors:
        print(field_error.field, field_error.message)
```

### 8.3 Built-In Retry Logic

The SDK includes configurable automatic retry with exponential backoff for transient errors:

```python
from sawt_ai import SawtAI
from sawt_ai.config import RetryConfig

client = SawtAI(
    api_key="...",
    retry=RetryConfig(
        max_retries=3,
        initial_delay=0.5,       # seconds
        max_delay=10.0,
        backoff_multiplier=2.0,
        retryable_errors=[RateLimitError, ServerError, TimeoutError],
    ),
)
```

Retry is applied by default for `429`, `500`, `502`, `503`, and `504` responses. It is **never** applied for `4xx` client errors (except `429`).

---

## 9. Authentication

### 9.1 Constructor with API Key

```python
# Python
from sawt_ai import SawtAI
client = SawtAI(api_key="sawt_live_...")
```

```typescript
// TypeScript
import { SawtAI } from "@sawt-ai/sdk";
const client = new SawtAI({ apiKey: "sawt_live_..." });
```

### 9.2 Environment Variable Fallback

If no API key is passed to the constructor, the SDK automatically reads from the `SAWT_AI_API_KEY` environment variable.

```python
# No explicit key needed if SAWT_AI_API_KEY is set
import os
os.environ["SAWT_AI_API_KEY"] = "sawt_live_..."
client = SawtAI()  # reads from env
```

```bash
# Shell
export SAWT_AI_API_KEY=sawt_live_...
python my_app.py
```

### 9.3 Signed URL for Widget (Frontend)

For browser-based and mobile widget embedding, the API key must never be exposed in client-side code. Instead, your backend generates a short-lived signed URL, and the frontend SDK uses it.

**Backend (Python):**

```python
# Generate signed URL on your server
signed = await client.agents.get_widget_url(agent_id="agent_xyz")
return { "signed_url": signed.signed_url }  # pass to your frontend
```

**Frontend (React):**

```tsx
import { useAgent } from "@sawt-ai/react";

function VoiceWidget({ signedUrl }: { signedUrl: string }) {
  const { startConversation, endConversation, isConnected } = useAgent({
    signedUrl,  // no API key needed in the browser
  });

  return <button onClick={startConversation}>Talk to Agent</button>;
}
```

---

## 10. Code Examples

### 10.1 Python — Text-to-Speech

```python
from sawt_ai import SawtAI

client = SawtAI()  # reads SAWT_AI_API_KEY from env

# Generate audio and save to file
audio = client.tts.generate(
    text="Welcome to Sawt AI. We make voice technology simple.",
    voice_id="voice_abc123",
    output_format="mp3_44100_128",
)
with open("output.mp3", "wb") as f:
    f.write(audio)

# Stream audio for real-time playback
import pyaudio
player = pyaudio.PyAudio()
stream = player.open(format=pyaudio.paInt16, channels=1, rate=44100, output=True)

for chunk in client.tts.stream(text="Streaming in real time!", voice_id="voice_abc123"):
    stream.write(chunk)
```

### 10.2 TypeScript — Text-to-Speech

```typescript
import { SawtAI } from "@sawt-ai/sdk";
import { createWriteStream } from "fs";

const client = new SawtAI();

// Generate and save
const audio = await client.tts.generate({
  text: "Welcome to Sawt AI.",
  voiceId: "voice_abc123",
  outputFormat: "mp3_44100_128",
});
const file = createWriteStream("output.mp3");
audio.pipe(file);

// Stream for real-time playback
const stream = await client.tts.stream({
  text: "Streaming audio in TypeScript.",
  voiceId: "voice_abc123",
});
for await (const chunk of stream) {
  audioPlayer.write(chunk);
}
```

### 10.3 Python — Speech-to-Text

```python
# Transcribe a file
with open("meeting_recording.mp3", "rb") as audio_file:
    result = client.stt.transcribe(
        audio=audio_file,
        language_code="en-US",
        diarize=True,
        timestamps="word",
    )

print(result.transcript)
for word in result.words:
    print(f"[{word.start:.2f}s] Speaker {word.speaker_id}: {word.text}")

# Real-time streaming transcription
import pyaudio

async with client.stt.stream() as ws:
    mic_stream = pyaudio.PyAudio().open(
        format=pyaudio.paInt16, channels=1, rate=16000, input=True
    )
    async for transcript in ws.transcripts():
        print("Partial:" if not transcript.is_final else "Final:", transcript.transcript)
```

### 10.4 Python — Voice Cloning

```python
import glob

# Instant clone
with open("sample.mp3", "rb") as f:
    voice = client.voices.clone(
        name="My Custom Voice",
        files=[f],
        description="A warm, professional narrator voice",
        labels={"accent": "american", "gender": "female"},
    )
print(f"Voice created: {voice.voice_id}")

# Professional clone (asynchronous training)
samples = [open(f, "rb") for f in glob.glob("samples/*.wav")]
consent = open("consent.wav", "rb")
job = client.voices.clone_professional(
    name="Studio Voice",
    files=samples,
    consent_audio=consent,
)
print(f"Training started: {job.training_job_id}")

# Poll for completion
import time
while True:
    status = client.voices.get_training_status(voice_id=job.voice_id)
    print(f"Status: {status.status} ({status.progress_percent}%)")
    if status.status in ("ready", "failed"):
        break
    time.sleep(15)
```

### 10.5 TypeScript — Voice Design

```typescript
// Design a voice from description
const candidates = await client.voices.design({
  gender: "male",
  age: "middle_aged",
  accent: "british",
  description: "A calm, authoritative voice for news reading",
  count: 3,
});

// Preview candidates
for (const candidate of candidates.voices) {
  const preview = await client.voices.previewDesign({
    generatedVoiceId: candidate.generatedVoiceId,
    text: "Good evening. Here are tonight's top stories.",
  });
  await writeFile(`preview_${candidate.generatedVoiceId}.mp3`, preview);
}
```

### 10.6 Python — Conversational Agent

```python
from sawt_ai import AsyncSawtAI
from sawt_ai.audio import DefaultAudioInterface

client = AsyncSawtAI()

# Create a conversation session
conversation = client.agents.conversation(
    agent_id="agent_xyz",
    audio_interface=DefaultAudioInterface(),
)

# Register client-side tools
@conversation.tool("lookup_order")
async def lookup_order(order_id: str) -> dict:
    order = await orders_db.get(order_id)
    return {"status": order.status, "eta": order.eta}

# Set up callbacks
conversation.on_agent_response = lambda text: print(f"Agent: {text}")
conversation.on_user_transcript = lambda text: print(f"User: {text}")

# Start the session (blocks until call ends)
await conversation.start_session()
```

### 10.7 TypeScript — Agent with React Hook

```tsx
import { useAgent } from "@sawt-ai/react";

function CustomerSupportWidget() {
  const {
    startConversation,
    endConversation,
    isConnected,
    agentTranscript,
    userTranscript,
    isSpeaking,
  } = useAgent({
    agentId: "agent_xyz",
    onConversationEnd: (reason) => console.log("Call ended:", reason),
    clientTools: {
      get_account_info: async ({ userId }: { userId: string }) => {
        const account = await fetchAccount(userId);
        return { name: account.name, plan: account.plan };
      },
    },
  });

  return (
    <div className="widget">
      {!isConnected ? (
        <button onClick={startConversation}>Start Support Chat</button>
      ) : (
        <>
          <div className={`indicator ${isSpeaking ? "speaking" : ""}`} />
          <p>Agent: {agentTranscript}</p>
          <p>You: {userTranscript}</p>
          <button onClick={endConversation}>End Call</button>
        </>
      )}
    </div>
  );
}
```

### 10.8 Python — Meeting Room

```python
from sawt_ai import AsyncSawtAI
from sawt_ai.audio import DefaultAudioInterface

client = AsyncSawtAI()

# Create a meeting room
room = await client.meetings.create(
    name="Product Demo",
    recording_enabled=True,
    transcript_enabled=True,
)

# Add an AI agent as a participant
await client.meetings.add_agent(
    room_id=room.room_id,
    agent_id="agent_notetaker",
    role="participant",
)

# Start and join the room
await room.start()
session = await room.join(audio_interface=DefaultAudioInterface())

# Listen for events
async for event in session.events():
    print(event)
    if isinstance(event, MeetingEndedEvent):
        break

# Get post-meeting artifacts
transcript = await room.get_transcript()
analytics = await room.get_analytics()
print(f"Meeting duration: {analytics.duration_seconds}s")
```

---

## 11. Versioning

### 11.1 API and SDK Version Alignment

SDK versions track the API version they target. The versioning scheme is:

```
SDK version: MAJOR.MINOR.PATCH
             ^     ^     ^
             |     |     └── Bug fixes, no API changes
             |     └──────── New endpoints or fields (backward compatible)
             └────────────── Breaking API version change
```

| API Version | SDK Major Version | Notes                                |
|-------------|-------------------|--------------------------------------|
| `v1`        | `1.x.x`           | Current stable                       |
| `v2`        | `2.x.x`           | Future; introduces breaking changes  |

When the API introduces a breaking change, a new major API version (`v2`) is released. SDK v1 continues to be maintained for 12 months after v2 GA. Developers control which API version they target:

```python
# Pin to v1 API explicitly
client = SawtAI(api_version="v1")
```

### 11.2 Semver Commitment

- `PATCH` bumps: no code changes required
- `MINOR` bumps: new features available, no existing code breaks
- `MAJOR` bumps: migration guide provided; see `MIGRATION.md` in the SDK repo

### 11.3 Changelog

Every SDK release includes a `CHANGELOG.md` with:
- API changes it includes
- New SDK features or improvements
- Deprecations (with removal timeline)
- Breaking changes and migration steps

The changelog is auto-generated from the Fern diff between the old and new OpenAPI specs and human-edited before release.

### 11.4 Deprecation Policy

Deprecated fields and methods are:
1. Annotated with `@deprecated` decorators / JSDoc tags
2. Documented in the changelog with the removal version
3. Retained for a minimum of 2 minor versions before removal
4. Announced via email to registered API users

---

## 12. Documentation

### 12.1 Auto-Generated API Reference

Fern generates a complete API reference per SDK from the OpenAPI spec plus docstrings in each SDK. This is published to `docs.sawt.ai` and kept in sync with every release via the CI/CD pipeline.

Each SDK's reference page includes:
- Class and method signatures
- Parameter descriptions and types
- Return type descriptions
- Code examples (pulled from the `x-fern-examples` spec extension)
- Links to related REST API endpoint

### 12.2 Documentation Site Integration

The `docs.sawt.ai` site is structured to allow developers to select their language and see SDK-specific examples throughout all docs sections. Switching the language selector updates:
- All code examples
- API reference links
- Installation instructions

SDK docs structure mirrors the API resource groupings:
```
docs.sawt.ai/sdk/{language}/
├── getting-started
├── tts
├── stt
├── voices
├── agents
├── meetings
├── audio-processing
├── billing
└── reference/   ← auto-generated from OpenAPI
```

### 12.3 Interactive Playground

The docs site includes a browser-based playground powered by the TypeScript SDK (WASM build for browser compatibility) where developers can:
- Enter their API key securely (stored only in session)
- Call any endpoint interactively
- Inspect request/response payloads
- Play back audio responses in-browser

### 12.4 Jupyter Notebook Examples

The Python SDK ships with a `/examples` directory of Jupyter notebooks covering:
- `01-tts-quickstart.ipynb`
- `02-voice-cloning.ipynb`
- `03-streaming-agent.ipynb`
- `04-meeting-integration.ipynb`
- `05-dubbing-pipeline.ipynb`

These are also rendered on the docs site and runnable via Colab.

---

## Cross-References

- **ADR-006**: Decision record for choosing Fern as the SDK generation framework
- **ADR-003**: Authentication and API key architecture
- **API Specification Overview**: [api-specification-overview.md](./api-specification-overview.md)
- **Agent Architecture**: `docs/04-architecture/agent-architecture.md`
- **Meeting Room Architecture**: `docs/04-architecture/meeting-room-architecture.md`

---

*End of SDK Strategy*
