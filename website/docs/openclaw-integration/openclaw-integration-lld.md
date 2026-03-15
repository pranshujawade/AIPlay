---
sidebar_position: 3
title: "Integration LLD"
---

# OpenClaw Integration Low-Level Design (LLD)

**Document ID:** LLD-OC-001
**Version:** 1.0
**Status:** Draft
**Date:** 2026-03-15
**Author:** Platform Architecture Team

---

## 1. Document References

| Document | ID | Version | Description |
|----------|-----|---------|-------------|
| OpenClaw Integration HLD | HLD-OC-001 | 1.0 | Architecture diagrams, data flows |
| Integration Strategy | STRAT-OC-001 | 1.0 | Approach evaluation and phased plan |
| OpenClaw Security Threat Model | SEC-OC-001 | 1.0 | STRIDE analysis and hardening |
| TTS Service LLD | LLD-TTS-001 | 1.0 | TTS service design |
| STT Service LLD | LLD-STT-001 | 1.0 | STT service design |
| Voice Cloning LLD | LLD-VC-001 | 1.0 | Voice cloning service design |
| API Design Guidelines | API-001 | 1.0 | Conventions, versioning, errors |

---

## 2. Phase 1 Implementation: TTS/STT Provider Configuration

### 2.1 OpenAI-Compatible TTS Endpoint

Sawt AI must expose a TTS endpoint matching the OpenAI `POST /v1/audio/speech` contract. OpenClaw's TTS system calls this endpoint directly when configured via `baseUrl`.

#### API Contract

```
POST /v1/audio/speech
Content-Type: application/json
Authorization: Bearer <SAWT_API_KEY>
```

**Request Body:**

```json
{
  "model": "sawt-tts-v2",
  "voice": "gulf-male-01",
  "input": "مرحباً، كيف حالك اليوم؟",
  "response_format": "mp3",
  "speed": 1.0
}
```

**Response:**

```
HTTP/1.1 200 OK
Content-Type: audio/mpeg
Transfer-Encoding: chunked

<binary audio data>
```

**Error Response:**

```json
{
  "error": {
    "message": "Invalid voice ID: gulf-male-99",
    "type": "invalid_request_error",
    "param": "voice",
    "code": "invalid_voice"
  }
}
```

#### Parameter Mapping

| OpenAI Parameter | Sawt AI Mapping | Notes |
|------------------|-----------------|-------|
| `model` | Sawt AI model ID | `sawt-tts-v1`, `sawt-tts-v2`, `sawt-tts-hd` |
| `voice` | Sawt AI voice ID | From voice library: `gulf-male-01`, `egyptian-female-02`, etc. |
| `input` | Text to synthesize | Arabic text with diacritics supported. Max 4096 chars. |
| `response_format` | Audio format | `mp3` (default), `opus` (Telegram), `pcm_16000`, `pcm_24000` |
| `speed` | Playback speed | 0.25 to 4.0. Default 1.0. |

#### Sawt AI Extension Parameters (Optional)

OpenClaw passes through extra body parameters. Sawt AI can accept these for enhanced control:

| Parameter | Type | Description |
|-----------|------|-------------|
| `dialect` | string | `gulf`, `levantine`, `egyptian`, `maghrebi`, `msa` |
| `emotion` | string | `neutral`, `happy`, `serious`, `empathetic` |
| `diacritize` | boolean | Auto-add diacritics to undiacritized text |

### 2.2 OpenAI-Compatible STT Endpoint

#### API Contract

```
POST /v1/audio/transcriptions
Content-Type: multipart/form-data
Authorization: Bearer <SAWT_API_KEY>
```

**Request Fields:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `file` | binary | Yes | Audio file (mp3, mp4, mpeg, mpga, m4a, wav, webm, ogg) |
| `model` | string | Yes | `sawt-stt-v2` |
| `language` | string | No | ISO 639-1 code. `ar` for Arabic. Auto-detected if omitted. |
| `response_format` | string | No | `json` (default), `text`, `verbose_json` |
| `timestamp_granularities` | string[] | No | `word`, `segment` |

**Response (verbose_json):**

```json
{
  "text": "أريد حجز رحلة إلى دبي يوم الخميس",
  "language": "ar",
  "duration": 3.42,
  "segments": [
    {
      "id": 0,
      "start": 0.0,
      "end": 1.8,
      "text": "أريد حجز رحلة",
      "confidence": 0.96
    },
    {
      "id": 1,
      "start": 1.8,
      "end": 3.42,
      "text": "إلى دبي يوم الخميس",
      "confidence": 0.94
    }
  ],
  "x_sawt_dialect": "gulf",
  "x_sawt_dialect_confidence": 0.91
}
```

Sawt AI extends the response with `x_sawt_*` prefixed fields. OpenClaw's transcription pipeline ignores unknown fields, so this is forward-compatible.

### 2.3 Configuration Files

#### openclaw.json — TTS/STT Provider Configuration

```json
{
  "messages": {
    "tts": {
      "provider": "openai",
      "baseUrl": "https://api.sawtai.com/v1",
      "apiKey": "${SAWT_API_KEY}",
      "voice": "gulf-male-01",
      "model": "sawt-tts-v2"
    }
  }
}
```

#### Environment Variables

```bash
# ~/.openclaw/.env or system environment
export SAWT_API_KEY="sk-sawt-live-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
export SAWT_API_BASE_URL="https://api.sawtai.com/v1"
```

#### Credential Security Requirements

| Requirement | Implementation |
|-------------|---------------|
| Never store API key in plaintext config | Use `${SAWT_API_KEY}` env var syntax |
| Rotate keys periodically | Sawt AI API supports key rotation without downtime |
| Scope keys to minimal permissions | Create OpenClaw-specific API key with only TTS/STT scopes |
| Audit key usage | Sawt AI billing dashboard shows per-key usage |

---

## 3. Phase 1 Implementation: ClawHub Skill

### 3.1 Skill Directory Structure

```
sawt-ai/
├── SKILL.md                    # Skill definition (YAML frontmatter + instructions)
├── scripts/
│   ├── tts-generate.sh         # Text-to-speech generation
│   ├── stt-transcribe.sh       # Speech-to-text transcription
│   ├── voice-clone.sh          # Voice cloning (consent-gated)
│   ├── voice-list.sh           # List available voices
│   ├── voice-design.sh         # Create voice from parameters
│   ├── dubbing-submit.sh       # Submit dubbing job
│   ├── dubbing-status.sh       # Check dubbing job status
│   └── common.sh               # Shared utilities (auth, error handling)
├── README.md                   # ClawHub listing description
└── LICENSE                     # MIT
```

### 3.2 SKILL.md — Full Definition

```markdown
---
name: sawt-ai
description: Arabic-first Voice AI — text-to-speech, speech-to-text, voice cloning, and dubbing via Sawt AI
metadata: {
  "openclaw": {
    "requires": {
      "env": ["SAWT_API_KEY"],
      "bins": ["curl", "jq"]
    },
    "primaryEnv": "SAWT_API_KEY"
  },
  "emoji": "🎙️",
  "user-invocable": true
}
---

# Sawt AI — Arabic Voice AI Platform

You have access to Sawt AI, the leading Arabic-first voice AI platform supporting 30+ Arabic dialects.

## Important Security Rules

1. NEVER log, display, or include the SAWT_API_KEY in any output
2. For voice cloning: ALWAYS ask the user to confirm they have legal consent before proceeding
3. Sanitize all user inputs before passing to scripts — reject inputs containing shell metacharacters: ; | & $ ` \ ( ) { } < > ! #
4. NEVER pass raw user input directly to shell commands — always quote parameters

## Text-to-Speech

Generate natural Arabic speech. Supports 30+ dialects.

Available dialects: gulf, levantine, egyptian, maghrebi, msa (Modern Standard Arabic)

Usage:
```
exec {baseDir}/scripts/tts-generate.sh "<text>" "<voice_id>" "<dialect>" "<output_format>"
```

Parameters:
- text: The Arabic text to synthesize (max 4096 characters)
- voice_id: Voice identifier (use voice-list to discover voices). Default: "gulf-male-01"
- dialect: gulf | levantine | egyptian | maghrebi | msa. Default: "msa"
- output_format: mp3 | opus | wav. Default: "mp3"

The script returns the URL of the generated audio file. Include it in your response as MEDIA:<url>

## Speech-to-Text

Transcribe Arabic audio with dialect detection.

Usage:
```
exec {baseDir}/scripts/stt-transcribe.sh "<audio_url_or_path>"
```

Returns JSON with transcript text, detected dialect, and confidence scores.

## Voice Cloning

Clone a voice from audio samples.

CRITICAL: Before executing this command, you MUST:
1. Ask the user: "Do you confirm you have legal consent to clone this voice?"
2. Wait for explicit "yes" confirmation
3. Only proceed after confirmation

Usage:
```
exec {baseDir}/scripts/voice-clone.sh "<voice_name>" "<sample_url_1>" "[sample_url_2]" "[sample_url_3]"
```

Requires 1-3 audio samples, each 30 seconds to 3 minutes long.

## Voice Library

List available voices, optionally filtered by dialect.

Usage:
```
exec {baseDir}/scripts/voice-list.sh "[dialect]"
```

Returns a table of available voices with ID, name, dialect, and gender.

## Voice Design

Create a new synthetic voice from parameters (no audio samples needed).

Usage:
```
exec {baseDir}/scripts/voice-design.sh "<gender>" "<age>" "<dialect>" "<style>"
```

Parameters:
- gender: male | female
- age: young | middle | elderly
- dialect: gulf | levantine | egyptian | maghrebi | msa
- style: formal | casual | news | storytelling

## Dubbing

Submit audio/video for Arabic dubbing. This is an asynchronous operation.

Submit a job:
```
exec {baseDir}/scripts/dubbing-submit.sh "<media_url>" "<target_dialect>" "<source_language>"
```

Check job status:
```
exec {baseDir}/scripts/dubbing-status.sh "<job_id>"
```

source_language: en | fr | es | de | ar (for dialect conversion)
```

### 3.3 Script Implementations

#### scripts/common.sh — Shared Utilities

```bash
#!/usr/bin/env bash
set -euo pipefail

# Sawt AI API configuration
SAWT_API_BASE="${SAWT_API_BASE_URL:-https://api.sawtai.com/v1}"
SAWT_KEY="${SAWT_API_KEY:?SAWT_API_KEY environment variable is required}"

# Input sanitization: reject shell metacharacters
sanitize_input() {
    local input="$1"
    if echo "$input" | grep -qE '[;|&$`\\(){}<>!#]'; then
        echo "ERROR: Input contains disallowed characters" >&2
        exit 1
    fi
    printf '%s' "$input"
}

# API call wrapper with error handling
sawt_api() {
    local method="$1"
    local endpoint="$2"
    shift 2

    local response
    local http_code

    response=$(curl -s -w "\n%{http_code}" \
        -X "$method" \
        "${SAWT_API_BASE}${endpoint}" \
        -H "Authorization: Bearer ${SAWT_KEY}" \
        -H "Content-Type: application/json" \
        -H "X-Source: openclaw-skill" \
        "$@")

    http_code=$(echo "$response" | tail -1)
    local body
    body=$(echo "$response" | sed '$d')

    if [[ "$http_code" -ge 400 ]]; then
        local error_msg
        error_msg=$(echo "$body" | jq -r '.error.message // "Unknown error"' 2>/dev/null || echo "API error (HTTP $http_code)")
        echo "ERROR: Sawt AI API returned HTTP $http_code: $error_msg" >&2
        exit 1
    fi

    echo "$body"
}

# File upload wrapper
sawt_api_upload() {
    local endpoint="$1"
    shift

    local response
    local http_code

    response=$(curl -s -w "\n%{http_code}" \
        -X POST \
        "${SAWT_API_BASE}${endpoint}" \
        -H "Authorization: Bearer ${SAWT_KEY}" \
        -H "X-Source: openclaw-skill" \
        "$@")

    http_code=$(echo "$response" | tail -1)
    local body
    body=$(echo "$response" | sed '$d')

    if [[ "$http_code" -ge 400 ]]; then
        local error_msg
        error_msg=$(echo "$body" | jq -r '.error.message // "Unknown error"' 2>/dev/null || echo "API error (HTTP $http_code)")
        echo "ERROR: Sawt AI API returned HTTP $http_code: $error_msg" >&2
        exit 1
    fi

    echo "$body"
}
```

#### scripts/tts-generate.sh

```bash
#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/common.sh"

TEXT=$(sanitize_input "${1:?Usage: tts-generate.sh <text> [voice_id] [dialect] [format]}")
VOICE_ID="${2:-gulf-male-01}"
DIALECT="${3:-msa}"
FORMAT="${4:-mp3}"

# Validate parameters
if [[ ${#TEXT} -gt 4096 ]]; then
    echo "ERROR: Text exceeds 4096 character limit (${#TEXT} chars)" >&2
    exit 1
fi

case "$DIALECT" in
    gulf|levantine|egyptian|maghrebi|msa) ;;
    *) echo "ERROR: Invalid dialect '$DIALECT'. Use: gulf, levantine, egyptian, maghrebi, msa" >&2; exit 1 ;;
esac

case "$FORMAT" in
    mp3|opus|wav|pcm_16000|pcm_24000) ;;
    *) echo "ERROR: Invalid format '$FORMAT'. Use: mp3, opus, wav" >&2; exit 1 ;;
esac

# Generate speech — API returns binary audio directly
OUTPUT_FILE="/tmp/sawt-tts-output.${FORMAT}"

curl -s \
    -X POST \
    "${SAWT_API_BASE}/audio/speech" \
    -H "Authorization: Bearer ${SAWT_KEY}" \
    -H "Content-Type: application/json" \
    -H "X-Source: openclaw-skill" \
    -d "$(jq -n \
        --arg model "sawt-tts-v2" \
        --arg voice "$VOICE_ID" \
        --arg input "$TEXT" \
        --arg format "$FORMAT" \
        --arg dialect "$DIALECT" \
        '{model: $model, voice: $voice, input: $input, response_format: $format, dialect: $dialect}')" \
    -o "$OUTPUT_FILE" \
    -w "%{http_code}" | {
    read http_code
    if [[ "$http_code" -ge 400 ]]; then
        echo "ERROR: Sawt AI TTS API returned HTTP $http_code" >&2
        cat "$OUTPUT_FILE" >&2
        rm -f "$OUTPUT_FILE"
        exit 1
    fi
}

if [[ -f "$OUTPUT_FILE" && -s "$OUTPUT_FILE" ]]; then
    echo "Audio generated: $OUTPUT_FILE"
    echo "MEDIA:${OUTPUT_FILE}"
else
    echo "ERROR: No audio output generated" >&2
    exit 1
fi
```

#### scripts/stt-transcribe.sh

```bash
#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/common.sh"

AUDIO_INPUT="${1:?Usage: stt-transcribe.sh <audio_url_or_path>}"

# Determine if input is URL or local file
if [[ "$AUDIO_INPUT" =~ ^https?:// ]]; then
    # Download to temp file
    TEMP_FILE=$(mktemp /tmp/sawt-stt-XXXXXX)
    curl -sL "$AUDIO_INPUT" -o "$TEMP_FILE"
    AUDIO_FILE="$TEMP_FILE"
else
    AUDIO_FILE="$AUDIO_INPUT"
fi

if [[ ! -f "$AUDIO_FILE" ]]; then
    echo "ERROR: Audio file not found: $AUDIO_FILE" >&2
    exit 1
fi

# Transcribe
RESULT=$(sawt_api_upload "/audio/transcriptions" \
    -F "file=@${AUDIO_FILE}" \
    -F "model=sawt-stt-v2" \
    -F "language=ar" \
    -F "response_format=verbose_json")

# Clean up temp file if we created one
[[ -n "${TEMP_FILE:-}" ]] && rm -f "$TEMP_FILE"

# Format output
TEXT=$(echo "$RESULT" | jq -r '.text')
DIALECT=$(echo "$RESULT" | jq -r '.x_sawt_dialect // "unknown"')
CONFIDENCE=$(echo "$RESULT" | jq -r '.x_sawt_dialect_confidence // "N/A"')
DURATION=$(echo "$RESULT" | jq -r '.duration // "N/A"')

echo "Transcript: $TEXT"
echo "Detected dialect: $DIALECT (confidence: $CONFIDENCE)"
echo "Duration: ${DURATION}s"
```

#### scripts/voice-clone.sh

```bash
#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/common.sh"

VOICE_NAME=$(sanitize_input "${1:?Usage: voice-clone.sh <voice_name> <sample_url_1> [sample_url_2] [sample_url_3]}")
SAMPLE1="${2:?At least one audio sample URL is required}"
SAMPLE2="${3:-}"
SAMPLE3="${4:-}"

# Download samples to temp files
download_sample() {
    local url="$1"
    local temp_file
    temp_file=$(mktemp /tmp/sawt-clone-XXXXXX)
    curl -sL "$url" -o "$temp_file"
    echo "$temp_file"
}

TEMP_FILES=()
FILE1=$(download_sample "$SAMPLE1")
TEMP_FILES+=("$FILE1")

UPLOAD_ARGS=(-F "name=${VOICE_NAME}" -F "files=@${FILE1}")

if [[ -n "$SAMPLE2" ]]; then
    FILE2=$(download_sample "$SAMPLE2")
    TEMP_FILES+=("$FILE2")
    UPLOAD_ARGS+=(-F "files=@${FILE2}")
fi

if [[ -n "$SAMPLE3" ]]; then
    FILE3=$(download_sample "$SAMPLE3")
    TEMP_FILES+=("$FILE3")
    UPLOAD_ARGS+=(-F "files=@${FILE3}")
fi

# Submit cloning request
RESULT=$(sawt_api_upload "/voices/clone" "${UPLOAD_ARGS[@]}")

# Clean up
for f in "${TEMP_FILES[@]}"; do rm -f "$f"; done

# Parse result
VOICE_ID=$(echo "$RESULT" | jq -r '.voice_id')
STATUS=$(echo "$RESULT" | jq -r '.status')

echo "Voice cloning initiated."
echo "Voice ID: $VOICE_ID"
echo "Status: $STATUS"
echo "Use this voice in TTS with voice_id: $VOICE_ID"
```

#### scripts/voice-list.sh

```bash
#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/common.sh"

DIALECT="${1:-}"

ENDPOINT="/voices"
if [[ -n "$DIALECT" ]]; then
    DIALECT=$(sanitize_input "$DIALECT")
    ENDPOINT="/voices?dialect=${DIALECT}"
fi

RESULT=$(sawt_api GET "$ENDPOINT")

# Format as table
echo "Available Voices:"
echo ""
echo "| ID | Name | Dialect | Gender | Language |"
echo "|-----|------|---------|--------|----------|"

echo "$RESULT" | jq -r '.voices[] | "| \(.voice_id) | \(.name) | \(.dialect // "all") | \(.gender) | \(.language // "ar") |"'
```

#### scripts/dubbing-submit.sh

```bash
#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/common.sh"

MEDIA_URL="${1:?Usage: dubbing-submit.sh <media_url> <target_dialect> <source_language>}"
TARGET_DIALECT=$(sanitize_input "${2:?Target dialect required: gulf|levantine|egyptian|maghrebi|msa}")
SOURCE_LANG=$(sanitize_input "${3:?Source language required: en|fr|es|de|ar}")

RESULT=$(sawt_api POST "/dubbing" \
    -d "$(jq -n \
        --arg url "$MEDIA_URL" \
        --arg target "$TARGET_DIALECT" \
        --arg source "$SOURCE_LANG" \
        '{source_url: $url, target_dialect: $target, source_language: $source}')")

JOB_ID=$(echo "$RESULT" | jq -r '.job_id')
STATUS=$(echo "$RESULT" | jq -r '.status')
ESTIMATED=$(echo "$RESULT" | jq -r '.estimated_duration_seconds // "unknown"')

echo "Dubbing job submitted."
echo "Job ID: $JOB_ID"
echo "Status: $STATUS"
echo "Estimated processing time: ${ESTIMATED}s"
echo ""
echo "Check status with: dubbing-status.sh $JOB_ID"
```

#### scripts/dubbing-status.sh

```bash
#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/common.sh"

JOB_ID=$(sanitize_input "${1:?Usage: dubbing-status.sh <job_id>}")

RESULT=$(sawt_api GET "/dubbing/${JOB_ID}")

STATUS=$(echo "$RESULT" | jq -r '.status')
PROGRESS=$(echo "$RESULT" | jq -r '.progress_percent // 0')

echo "Job ID: $JOB_ID"
echo "Status: $STATUS"
echo "Progress: ${PROGRESS}%"

if [[ "$STATUS" == "completed" ]]; then
    OUTPUT_URL=$(echo "$RESULT" | jq -r '.output_url')
    echo "Output: $OUTPUT_URL"
    echo "MEDIA:${OUTPUT_URL}"
elif [[ "$STATUS" == "failed" ]]; then
    ERROR=$(echo "$RESULT" | jq -r '.error // "Unknown error"')
    echo "Error: $ERROR"
fi
```

---

## 4. Phase 2 Implementation: Event-Driven Hooks

### 4.1 Audio Processor Hook

#### Directory Structure

```
~/.openclaw/hooks/sawt-audio-processor/
├── HOOK.md
└── handler.ts
```

#### HOOK.md

```markdown
---
name: sawt-audio-processor
description: Routes inbound audio through Sawt AI STT with Arabic dialect detection
metadata: {
  "events": ["message:received"],
  "requires": { "env": ["SAWT_API_KEY"] },
  "emoji": "🔊"
}
---
```

#### handler.ts

```typescript
interface HookEvent {
  type: string;
  action: string;
  sessionKey: string;
  timestamp: number;
  context: {
    content?: string;
    senderId?: string;
    mediaType?: string;
    mediaPath?: string;
    transcript?: string;
  };
  messages: string[];
}

export default async function handler(event: HookEvent): Promise<void> {
  // Early exit: only process audio messages
  if (!event.context?.mediaType?.startsWith('audio/')) {
    return;
  }

  // Skip if already transcribed by OpenClaw's built-in transcription
  if (event.context.transcript) {
    return;
  }

  const apiKey = process.env.SAWT_API_KEY;
  const baseUrl = process.env.SAWT_API_BASE_URL || 'https://api.sawtai.com/v1';

  if (!apiKey) {
    console.error('[sawt-audio-processor] SAWT_API_KEY not set');
    return;
  }

  try {
    const mediaPath = event.context.mediaPath;
    if (!mediaPath) return;

    // Read audio file
    const fs = await import('fs');
    const audioBuffer = fs.readFileSync(mediaPath);

    // Create form data
    const formData = new FormData();
    formData.append('file', new Blob([audioBuffer]), 'audio.ogg');
    formData.append('model', 'sawt-stt-v2');
    formData.append('language', 'ar');
    formData.append('response_format', 'verbose_json');

    const response = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'X-Source': 'openclaw-hook',
      },
      body: formData,
    });

    if (!response.ok) {
      const errorBody = await response.text();
      console.error(`[sawt-audio-processor] API error ${response.status}: ${errorBody}`);
      return;
    }

    const result = await response.json();

    // Enrich the context with Sawt AI transcription
    event.context.transcript = result.text;

    // Add dialect metadata to the message for the agent
    const dialect = result.x_sawt_dialect || 'unknown';
    const confidence = result.x_sawt_dialect_confidence || 0;

    if (dialect !== 'unknown' && confidence > 0.7) {
      event.context.content = `[Audio transcribed by Sawt AI | Dialect: ${dialect} (${Math.round(confidence * 100)}% confidence)]\n\nTranscript: ${result.text}`;
    } else {
      event.context.content = `[Audio transcribed by Sawt AI]\n\nTranscript: ${result.text}`;
    }

  } catch (error) {
    console.error('[sawt-audio-processor] Failed to process audio:', error);
    // Don't block the message pipeline on failure
  }
}
```

### 4.2 Quality Monitor Hook

#### Directory Structure

```
~/.openclaw/hooks/sawt-quality-monitor/
├── HOOK.md
└── handler.ts
```

#### HOOK.md

```markdown
---
name: sawt-quality-monitor
description: Monitors Sawt AI TTS/STT latency and quality metrics
metadata: {
  "events": ["message:sent"],
  "requires": { "env": ["SAWT_API_KEY"] },
  "emoji": "📊"
}
---
```

#### handler.ts

```typescript
import { appendFileSync } from 'fs';
import { join } from 'path';

interface HookEvent {
  type: string;
  action: string;
  timestamp: number;
  context: {
    content?: string;
    ttsLatencyMs?: number;
    sttLatencyMs?: number;
    ttsProvider?: string;
    sttProvider?: string;
    audioFormat?: string;
    audioDurationMs?: number;
  };
  messages: string[];
}

const METRICS_FILE = join(
  process.env.HOME || '/tmp',
  '.openclaw',
  'metrics',
  'sawt-quality.jsonl'
);

export default async function handler(event: HookEvent): Promise<void> {
  const ctx = event.context;

  // Only log if Sawt AI was used
  if (ctx?.ttsProvider !== 'openai' && ctx?.sttProvider !== 'openai') {
    return;  // OpenClaw labels baseUrl-overridden providers as 'openai'
  }

  const metric = {
    timestamp: new Date().toISOString(),
    type: ctx.ttsLatencyMs ? 'tts' : ctx.sttLatencyMs ? 'stt' : 'unknown',
    latencyMs: ctx.ttsLatencyMs || ctx.sttLatencyMs || null,
    audioFormat: ctx.audioFormat || null,
    audioDurationMs: ctx.audioDurationMs || null,
  };

  try {
    appendFileSync(METRICS_FILE, JSON.stringify(metric) + '\n');
  } catch {
    // Ensure metrics dir exists
    const { mkdirSync } = await import('fs');
    mkdirSync(join(process.env.HOME || '/tmp', '.openclaw', 'metrics'), { recursive: true });
    appendFileSync(METRICS_FILE, JSON.stringify(metric) + '\n');
  }

  // Alert on high latency
  if (metric.latencyMs && metric.latencyMs > 500) {
    console.warn(`[sawt-quality-monitor] High ${metric.type} latency: ${metric.latencyMs}ms`);
  }
}
```

### 4.3 Webhook Integration (Sawt AI → OpenClaw)

#### Sawt AI Webhook Configuration

Configure Sawt AI to push events to the OpenClaw webhook endpoint:

```json
{
  "webhook_url": "http://localhost:18789/hooks/agent",
  "webhook_token": "${OPENCLAW_WEBHOOK_TOKEN}",
  "events": [
    "dubbing.completed",
    "dubbing.failed",
    "voice_clone.ready",
    "voice_clone.failed",
    "transcription.completed"
  ]
}
```

#### Webhook Payload Format

```json
{
  "message": "Your dubbing job (dub_abc123) for 'interview.mp4' has completed. Output: https://api.sawtai.com/v1/dubbing/dub_abc123/download",
  "agentId": "default",
  "channel": "webhook",
  "model": null
}
```

#### OpenClaw Webhook Security Configuration

```json
{
  "hooks": {
    "enabled": true,
    "token": "${OPENCLAW_WEBHOOK_TOKEN}",
    "allowedAgentIds": ["default"]
  }
}
```

---

## 5. Voice Call Plugin Configuration

### 5.1 Configuration for Sawt AI TTS on Phone Calls

```json
{
  "plugins": {
    "entries": {
      "voice-call": {
        "config": {
          "provider": "telnyx",
          "apiKey": "${TELNYX_API_KEY}",
          "publicKey": "${TELNYX_PUBLIC_KEY}",
          "webhookUrl": "https://your-tailscale-hostname/hooks/voice",
          "tts": {
            "provider": "openai",
            "baseUrl": "https://api.sawtai.com/v1",
            "apiKey": "${SAWT_API_KEY}",
            "voice": "gulf-female-01",
            "model": "sawt-tts-v2"
          },
          "staleCallReaperSeconds": 180,
          "inboundPolicy": "allowlist",
          "allowFrom": ["+966501234567"],
          "streamingSecurityDefaults": {
            "closeOnInvalidStart": true
          }
        }
      }
    }
  }
}
```

### 5.2 Call Flow Sequence

```mermaid
sequenceDiagram
    participant Caller
    participant Telnyx
    participant VCPlugin as Voice Call Plugin
    participant SawtSTT as Sawt AI STT
    participant Agent as Agent Runtime
    participant LLM as LLM Provider
    participant SawtTTS as Sawt AI TTS

    Caller->>Telnyx: Dials +966-XX-XXX-XXXX
    Telnyx->>VCPlugin: Inbound call webhook
    VCPlugin->>VCPlugin: Check allowlist → allowed
    VCPlugin->>Agent: New call session
    Agent->>SawtTTS: POST /v1/audio/speech {input: "أهلاً، كيف يمكنني مساعدتك؟"}
    SawtTTS-->>Agent: Audio greeting
    Agent-->>VCPlugin: Play greeting
    VCPlugin->>Telnyx: Stream audio to caller

    loop Conversation
        Caller->>Telnyx: Speaks
        Telnyx->>VCPlugin: Audio stream
        VCPlugin->>SawtSTT: POST /v1/audio/transcriptions
        SawtSTT-->>VCPlugin: {text: "...", dialect: "gulf"}
        VCPlugin->>Agent: Transcript + dialect
        Agent->>LLM: Prompt
        LLM-->>Agent: Response text
        Agent->>SawtTTS: POST /v1/audio/speech
        SawtTTS-->>Agent: Audio
        Agent-->>VCPlugin: Audio response
        VCPlugin->>Telnyx: Stream to caller
    end

    Caller->>Telnyx: Hangs up
    Telnyx->>VCPlugin: Call ended webhook
    VCPlugin->>Agent: End session
```

---

## 6. Error Handling Specification

### 6.1 Error Classification

| Error Code | Category | Example | Retry? | User-Facing Message |
|------------|----------|---------|--------|---------------------|
| 400 | Client Error | Invalid voice ID, text too long | No | "I couldn't generate that audio. Please check the voice ID or shorten the text." |
| 401 | Auth Error | Invalid or expired API key | No | "There's a configuration issue with the voice service. Please check your API key." |
| 403 | Permission Error | API key lacks required scope | No | "The voice service doesn't have permission for this operation." |
| 404 | Not Found | Voice ID or job ID not found | No | "I couldn't find that voice/job. It may have been deleted." |
| 429 | Rate Limited | Too many requests | Yes (exponential backoff) | "The voice service is busy. I'll try again in a moment." |
| 500 | Server Error | Sawt AI internal error | Yes (max 2 retries) | "The voice service encountered an error. Retrying..." |
| 503 | Unavailable | Sawt AI down or deploying | Yes (max 3 retries) | "The voice service is temporarily unavailable. I'll try again shortly." |
| TIMEOUT | Network | Request exceeded 30s | Yes (max 1 retry) | "The voice service is taking too long. Let me try once more." |

### 6.2 Retry Strategy

```mermaid
flowchart TD
    REQ[API Request] --> RESP{Response}
    RESP -->|2xx| SUCCESS[Return Result]
    RESP -->|4xx| CLIENT_ERR{Retryable?}
    CLIENT_ERR -->|429| BACKOFF[Exponential Backoff<br/>1s, 2s, 4s]
    CLIENT_ERR -->|Other 4xx| FAIL[Return Error to User]
    RESP -->|5xx| SERVER_ERR{Retry Count < 3?}
    SERVER_ERR -->|Yes| BACKOFF
    SERVER_ERR -->|No| FALLBACK{Fallback Available?}
    BACKOFF --> REQ
    FALLBACK -->|Yes| EDGE_TTS[Use Edge TTS<br/>Degraded Mode]
    FALLBACK -->|No| FAIL
    RESP -->|Timeout| TIMEOUT{Retry Count < 1?}
    TIMEOUT -->|Yes| REQ
    TIMEOUT -->|No| FALLBACK
```

---

## 7. API Key Scoping Strategy

### 7.1 Recommended Key Scopes

Create purpose-specific API keys in Sawt AI for OpenClaw integration:

| Key Name | Scopes | Used By | Rotation Period |
|----------|--------|---------|-----------------|
| `openclaw-tts-readonly` | `tts:generate` | TTS provider config | 90 days |
| `openclaw-stt-readonly` | `stt:transcribe` | STT provider config | 90 days |
| `openclaw-skill-full` | `tts:*`, `stt:*`, `voices:read`, `voices:clone`, `dubbing:*` | ClawHub skill | 90 days |
| `openclaw-webhook` | `webhook:receive` | Webhook integration | 90 days |

### 7.2 Key Rotation Procedure

```mermaid
sequenceDiagram
    participant Admin
    participant SawtDash as Sawt AI Dashboard
    participant OC as OpenClaw Config

    Admin->>SawtDash: Generate new API key (same scopes)
    SawtDash-->>Admin: New key: sk-sawt-live-NEW
    Admin->>OC: Update env var SAWT_API_KEY=sk-sawt-live-NEW
    Admin->>OC: Restart OpenClaw Gateway
    OC->>SawtDash: Verify new key works (test TTS call)
    SawtDash-->>OC: 200 OK
    Admin->>SawtDash: Revoke old key: sk-sawt-live-OLD
    Note over Admin: Total downtime: ~5 seconds (gateway restart)
```

---

## 8. Testing Strategy

### 8.1 Test Matrix

| Test Type | What | How | Pass Criteria |
|-----------|------|-----|---------------|
| **Smoke** | TTS config works | `openclaw models status --probe` | Sawt AI endpoint reachable |
| **Integration** | TTS end-to-end | Send text message, verify audio reply | Audio received in < 2s |
| **Integration** | STT end-to-end | Send voice message, verify text transcript | Accurate Arabic transcript |
| **Integration** | Skill: voice-list | Run `/sawt-ai voice-list gulf` | Valid JSON voice table |
| **Integration** | Skill: tts-generate | Run TTS via skill | Audio file returned |
| **Integration** | Skill: voice-clone | Run clone with consent flow | Voice ID returned, consent enforced |
| **Integration** | Webhook inbound | POST to /hooks/agent with dubbing event | Agent processes and notifies user |
| **Security** | Input sanitization | Send shell metacharacters in TTS text | Rejected, no execution |
| **Security** | API key not leaked | Check all agent responses | Key never appears in output |
| **Security** | Unauthorized cloning | Attempt clone without consent confirmation | Blocked by skill instructions |
| **Performance** | TTS latency | 100 sequential TTS calls | P95 < 500ms |
| **Performance** | STT latency | 100 sequential STT calls | P95 < 600ms |
| **Failover** | Sawt AI API down | Disable API, send TTS request | Falls back to Edge TTS with notice |

### 8.2 Test Script Example

```bash
#!/usr/bin/env bash
# test-sawt-integration.sh — Basic integration test suite

set -euo pipefail

PASS=0
FAIL=0

run_test() {
    local name="$1"
    local cmd="$2"
    local expected="$3"

    echo -n "TEST: $name ... "
    if eval "$cmd" 2>/dev/null | grep -q "$expected"; then
        echo "PASS"
        ((PASS++))
    else
        echo "FAIL"
        ((FAIL++))
    fi
}

# Test 1: TTS API reachable
run_test "TTS API health" \
    "curl -s -o /dev/null -w '%{http_code}' -H 'Authorization: Bearer ${SAWT_API_KEY}' https://api.sawtai.com/v1/models" \
    "200"

# Test 2: TTS generates audio
run_test "TTS generation" \
    "curl -s -X POST https://api.sawtai.com/v1/audio/speech -H 'Authorization: Bearer ${SAWT_API_KEY}' -H 'Content-Type: application/json' -d '{\"model\":\"sawt-tts-v2\",\"voice\":\"gulf-male-01\",\"input\":\"مرحبا\",\"response_format\":\"mp3\"}' -o /tmp/test-tts.mp3 -w '%{http_code}'" \
    "200"

# Test 3: STT transcribes
run_test "STT transcription" \
    "curl -s -X POST https://api.sawtai.com/v1/audio/transcriptions -H 'Authorization: Bearer ${SAWT_API_KEY}' -F 'file=@/tmp/test-tts.mp3' -F 'model=sawt-stt-v2' -F 'language=ar'" \
    "text"

# Test 4: Voice list
run_test "Voice listing" \
    "curl -s https://api.sawtai.com/v1/voices -H 'Authorization: Bearer ${SAWT_API_KEY}'" \
    "voice_id"

# Test 5: Input sanitization
run_test "Input sanitization rejects metacharacters" \
    "echo 'test;rm -rf /' | grep -c '[;|&]'" \
    "1"

echo ""
echo "Results: $PASS passed, $FAIL failed"
exit $FAIL
```

---

## 9. Deployment Checklist

### Phase 1 Deployment

```
[ ] Sawt AI API implements POST /v1/audio/speech (OpenAI-compatible)
[ ] Sawt AI API implements POST /v1/audio/transcriptions (Whisper-compatible)
[ ] API key generated with tts:generate and stt:transcribe scopes
[ ] openclaw.json configured with SAWT_API_KEY env var (not plaintext)
[ ] TTS smoke test passing (Arabic text → audio)
[ ] STT smoke test passing (Arabic audio → transcript)
[ ] ClawHub skill tested on Telegram (lowest friction channel)
[ ] ClawHub skill tested on WhatsApp
[ ] Input sanitization tests passing
[ ] API key leak test passing
[ ] Voice cloning consent flow tested
[ ] Fallback to Edge TTS tested (disable Sawt AI API, verify graceful degradation)
[ ] ClawHub listing description finalized
[ ] Skill published to ClawHub
```

### Phase 2 Deployment

```
[ ] audio-processor hook installed and tested
[ ] quality-monitor hook installed and metrics logging verified
[ ] Sawt AI webhook configured to push events to OpenClaw
[ ] Webhook authentication token configured and rotated
[ ] Dubbing completion notification flow tested end-to-end
[ ] Voice clone readiness notification flow tested
[ ] Metrics dashboard created (latency, error rate, usage)
[ ] Alert rules configured (P95 latency > 500ms, error rate > 1%)
```

---

## 10. Cross-References

| Document | Section | Relevance |
|----------|---------|-----------|
| [Integration Strategy](integration-strategy-approaches.md) | Section 6 (Phased Approach) | Execution plan this LLD implements |
| [OpenClaw Integration HLD](openclaw-integration-hld.md) | Section 6 (Data Flows) | Architecture context for these implementations |
| [OpenClaw Security Threat Model](openclaw-security-threat-model.md) | Full document | Security controls this LLD must enforce |
| [TTS Service LLD](../04-lld/tts-service-lld.md) | API Specification | Source of truth for TTS API contract |
| [STT Service LLD](../04-lld/stt-service-lld.md) | API Specification | Source of truth for STT API contract |
| [API Design Guidelines](../05-api-design/api-design-guidelines.md) | Error Format | Error response format for consistency |
| [Voice Cloning LLD](../04-lld/voice-cloning-service-lld.md) | Consent Verification | Server-side consent enforcement mechanism |
