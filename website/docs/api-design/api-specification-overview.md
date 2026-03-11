---
sidebar_position: 2
title: "API Specification Overview"
---

# API Specification Overview

**Document:** API Specification Overview  
**Version:** 1.0.0  
**Platform:** Sawt AI  
**Base URL:** `https://api.sawt.ai/v1`  
**Last Updated:** 2026-03-12  

---

## Table of Contents

1. [Endpoint Summary Table](#endpoint-summary-table)
2. [Authentication & Rate Limiting](#authentication--rate-limiting)
3. [Text-to-Speech](#1-text-to-speech)
4. [Speech-to-Text](#2-speech-to-text)
5. [Voices](#3-voices)
6. [Pronunciation Dictionaries](#4-pronunciation-dictionaries)
7. [Audio Processing](#5-audio-processing)
8. [Dubbing](#6-dubbing)
9. [Alignment](#7-alignment)
10. [Agents](#8-agents)
11. [Agent Conversations](#9-agent-conversations)
12. [Agent Phone](#10-agent-phone)
13. [Agent Evaluation](#11-agent-evaluation)
14. [Meeting Rooms](#12-meeting-rooms)
15. [Workspaces](#13-workspaces)
16. [API Keys](#14-api-keys)
17. [Billing](#15-billing)
18. [Webhooks](#16-webhooks)
19. [Usage Analytics](#17-usage-analytics)

---

## Endpoint Summary Table

| Category               | Count | Protocol        |
|------------------------|-------|-----------------|
| Text-to-Speech         | 5     | REST + WebSocket |
| Speech-to-Text         | 2     | REST + WebSocket |
| Voices                 | 11    | REST            |
| Pronunciation Dicts    | 4     | REST            |
| Audio Processing       | 4     | REST            |
| Dubbing                | 4     | REST            |
| Alignment              | 1     | REST            |
| Agents                 | 12    | REST            |
| Agent Conversations    | 4     | REST + WebSocket |
| Agent Phone            | 3     | REST            |
| Agent Evaluation       | 3     | REST            |
| Meeting Rooms          | 12    | REST + WebSocket |
| Workspaces             | 6     | REST            |
| API Keys               | 4     | REST            |
| Billing                | 6     | REST            |
| Webhooks               | 4     | REST            |
| Usage Analytics        | 3     | REST            |
| **TOTAL**              | **88**| —               |

---

## Authentication & Rate Limiting

All REST endpoints require the `Authorization: Bearer <api_key>` header unless stated otherwise.  
WebSocket endpoints accept the API key via query parameter `?api_key=<key>` or the `Authorization` header during the HTTP upgrade handshake.

### Rate Limit Tiers

| Tier       | Limit                           | Applies To                          |
|------------|---------------------------------|-------------------------------------|
| `standard` | 100 req/min, 10,000 req/day     | General REST endpoints              |
| `streaming`| 20 concurrent streams           | Streaming & WebSocket endpoints     |
| `audio`    | 50 req/min, 5,000 req/day       | Audio processing, TTS generation    |
| `admin`    | 30 req/min                      | Billing, API keys, workspace admin  |
| `analytics`| 20 req/min                      | Usage analytics, reporting          |

Rate limit headers are returned on every response:
- `X-RateLimit-Limit`: requests allowed in the window
- `X-RateLimit-Remaining`: requests remaining in the window
- `X-RateLimit-Reset`: Unix timestamp when the window resets

---

## 1. Text-to-Speech

Base path: `/v1/tts`

---

### 1.1 Generate Audio

| Field        | Value                     |
|--------------|---------------------------|
| **Method**   | `POST`                    |
| **Path**     | `/v1/tts/generate`        |
| **Auth**     | Bearer token required     |
| **Rate Tier**| `audio`                   |

**Description:** Converts text to audio and returns the full audio file as a binary response. Best suited for short to medium-length texts where low latency is not critical.

**Request Body** (`application/json`):

| Field             | Type     | Required | Description                                         |
|-------------------|----------|----------|-----------------------------------------------------|
| `text`            | string   | Yes      | The text to synthesize (max 5,000 characters)       |
| `voice_id`        | string   | Yes      | ID of the voice to use                              |
| `model_id`        | string   | No       | TTS model; defaults to `sawt-tts-v2`                |
| `output_format`   | string   | No       | `mp3_44100_128`, `pcm_16000`, `opus_48000` (default: `mp3_44100_128`) |
| `voice_settings`  | object   | No       | Inline overrides for stability, similarity, style   |
| `language_code`   | string   | No       | BCP-47 language code, e.g., `en-US`, `ar-SA`        |
| `seed`            | integer  | No       | Reproducibility seed for deterministic output       |

**Response** (`audio/*`):  
Binary audio data in the requested format.  
Headers: `Content-Type`, `X-Character-Cost`, `X-Request-Id`

---

### 1.2 Stream Audio

| Field        | Value                     |
|--------------|---------------------------|
| **Method**   | `POST`                    |
| **Path**     | `/v1/tts/stream`          |
| **Auth**     | Bearer token required     |
| **Rate Tier**| `streaming`               |

**Description:** Streams audio chunks as they are generated using chunked transfer encoding. Ideal for real-time playback where time-to-first-byte matters.

**Request Body** (`application/json`): Same fields as `POST /v1/tts/generate`.

**Response** (`audio/mpeg` chunked):  
Server-Sent streaming of binary audio chunks.  
Headers: `Transfer-Encoding: chunked`, `X-Request-Id`

---

### 1.3 Generate with Timestamps

| Field        | Value                          |
|--------------|--------------------------------|
| **Method**   | `POST`                         |
| **Path**     | `/v1/tts/with-timestamps`      |
| **Auth**     | Bearer token required          |
| **Rate Tier**| `audio`                        |

**Description:** Generates audio and returns both the audio data (base64-encoded) and per-character/word-level timing alignment data in a single JSON response.

**Request Body** (`application/json`): Same fields as `POST /v1/tts/generate`.

**Response** (`application/json`):

| Field              | Type     | Description                                  |
|--------------------|----------|----------------------------------------------|
| `audio_base64`     | string   | Base64-encoded audio                         |
| `alignment`        | object   | `characters[]`, `character_start_times_seconds[]`, `character_end_times_seconds[]` |
| `normalized_alignment` | object | Same alignment for normalized text          |
| `request_id`       | string   | Unique request identifier                    |

---

### 1.4 WebSocket Stream Input

| Field        | Value                               |
|--------------|-------------------------------------|
| **Method**   | `WebSocket`                         |
| **Path**     | `wss://api.sawt.ai/v1/tts/ws/stream-input/\{voice_id\}` |
| **Auth**     | Query param `?api_key=<key>`        |
| **Rate Tier**| `streaming`                         |

**Description:** A persistent WebSocket connection that accepts text chunks and streams audio back in real time. Optimized for LLM output pipelines — send text as it is generated and receive audio with minimal latency.

**Client → Server Messages** (JSON):

| Field        | Type    | Description                                     |
|--------------|---------|-------------------------------------------------|
| `text`       | string  | Next chunk of text to synthesize                |
| `flush`      | boolean | If `true`, flush buffered audio immediately     |
| `eos`        | boolean | End-of-stream signal; closes the connection     |
| `voice_settings` | object | Optional per-message voice overrides         |

**Server → Client Messages**:
- Audio binary frames (raw PCM or MP3 chunks)
- JSON control frames: `\{ "type": "audio_start" \}`, `\{ "type": "audio_end" \}`, `\{ "type": "error", "message": "..." \}`

---

### 1.5 WebSocket Multi-Context Streaming

| Field        | Value                                       |
|--------------|---------------------------------------------|
| **Method**   | `WebSocket`                                 |
| **Path**     | `wss://api.sawt.ai/v1/tts/ws/multi-context` |
| **Auth**     | Query param `?api_key=<key>`                |
| **Rate Tier**| `streaming`                                 |

**Description:** Multiplexed WebSocket for managing multiple simultaneous TTS synthesis contexts over a single connection. Each context is identified by a `context_id`, enabling parallel synthesis streams for multi-speaker or multi-scene applications.

**Client → Server Messages** (JSON):

| Field        | Type    | Description                                             |
|--------------|---------|---------------------------------------------------------|
| `context_id` | string  | Identifies the synthesis context (UUID)                 |
| `voice_id`   | string  | Voice for this context                                  |
| `text`       | string  | Text chunk for this context                             |
| `eos`        | boolean | Close this specific context                             |

**Server → Client Messages**: Binary audio frames prefixed with `context_id` in a JSON envelope.

---

## 2. Speech-to-Text

Base path: `/v1/stt`

---

### 2.1 Transcribe Audio

| Field        | Value                     |
|--------------|---------------------------|
| **Method**   | `POST`                    |
| **Path**     | `/v1/stt/transcribe`      |
| **Auth**     | Bearer token required     |
| **Rate Tier**| `audio`                   |

**Description:** Transcribes an uploaded audio file to text. Supports a wide range of audio formats and returns a full transcript with optional word-level timestamps and speaker diarization.

**Request Body** (`multipart/form-data`):

| Field              | Type    | Required | Description                                          |
|--------------------|---------|----------|------------------------------------------------------|
| `audio`            | file    | Yes      | Audio file (MP3, WAV, FLAC, OGG, M4A; max 500 MB)   |
| `model_id`         | string  | No       | STT model; defaults to `sawt-stt-v2`                 |
| `language_code`    | string  | No       | BCP-47 code; auto-detected if omitted                |
| `diarize`          | boolean | No       | Enable speaker diarization (default: false)          |
| `timestamps`       | string  | No       | `word`, `character`, or `none` (default: `word`)     |
| `filter_profanity` | boolean | No       | Censor profane words (default: false)                |

**Response** (`application/json`):

| Field        | Type     | Description                                          |
|--------------|----------|------------------------------------------------------|
| `transcript` | string   | Full transcript text                                 |
| `words`      | array    | Per-word objects with `text`, `start`, `end`, `confidence`, `speaker_id` |
| `language`   | string   | Detected or specified language                       |
| `duration`   | float    | Audio duration in seconds                            |
| `request_id` | string   | Unique request identifier                            |

---

### 2.2 WebSocket Stream Transcription

| Field        | Value                                  |
|--------------|----------------------------------------|
| **Method**   | `WebSocket`                            |
| **Path**     | `wss://api.sawt.ai/v1/stt/ws/stream`  |
| **Auth**     | Query param `?api_key=<key>`           |
| **Rate Tier**| `streaming`                            |

**Description:** Real-time speech-to-text via WebSocket. Accepts raw audio chunks and returns partial and final transcript results as they are processed.

**Client → Server**: Binary audio frames (PCM 16-bit 16kHz recommended)

**Server → Client Messages** (JSON):

| Field          | Type    | Description                                |
|----------------|---------|--------------------------------------------|
| `type`         | string  | `partial_transcript` or `final_transcript` |
| `transcript`   | string  | Current transcript text                    |
| `words`        | array   | Word-level data (final only)               |
| `is_final`     | boolean | Whether this is a finalized result         |

---

## 3. Voices

Base path: `/v1/voices`

---

### 3.1 List Voices

| Field        | Value                  |
|--------------|------------------------|
| **Method**   | `GET`                  |
| **Path**     | `/v1/voices`           |
| **Auth**     | Bearer token required  |
| **Rate Tier**| `standard`             |

**Description:** Returns all voices available to the authenticated user including pre-built library voices and user-cloned voices.

**Query Parameters:** `page`, `page_size`, `category` (`cloned`, `library`, `professional`), `language`, `gender`

**Response:** `\{ "voices": [ \{ "voice_id", "name", "category", "labels", "preview_url", "available_for_tiers" \} ], "total", "page", "page_size" \}`

---

### 3.2 Get Voice

| Field        | Value                       |
|--------------|-----------------------------|
| **Method**   | `GET`                       |
| **Path**     | `/v1/voices/\{voice_id\}`     |
| **Auth**     | Bearer token required       |
| **Rate Tier**| `standard`                  |

**Description:** Returns detailed metadata for a specific voice including settings, sample information, and sharing status.

**Response:** `\{ "voice_id", "name", "description", "labels", "samples[]", "settings": \{ "stability", "similarity_boost", "style", "use_speaker_boost" \}, "sharing": \{ "status", "enabled" \} \}`

---

### 3.3 Update Voice Settings

| Field        | Value                                   |
|--------------|-----------------------------------------|
| **Method**   | `PATCH`                                 |
| **Path**     | `/v1/voices/\{voice_id\}/settings`        |
| **Auth**     | Bearer token required                   |
| **Rate Tier**| `standard`                              |

**Description:** Updates the default synthesis settings for a voice. These values are used unless overridden at request time.

**Request Body** (`application/json`):

| Field              | Type  | Range  | Description                           |
|--------------------|-------|--------|---------------------------------------|
| `stability`        | float | 0–1    | Consistency of delivery               |
| `similarity_boost` | float | 0–1    | Adherence to original voice           |
| `style`            | float | 0–1    | Expressiveness of the output          |
| `use_speaker_boost`| bool  | —      | Enhances similarity to speaker        |

**Response:** Updated voice settings object.

---

### 3.4 Add Voice Samples

| Field        | Value                                  |
|--------------|----------------------------------------|
| **Method**   | `POST`                                 |
| **Path**     | `/v1/voices/\{voice_id\}/samples`        |
| **Auth**     | Bearer token required                  |
| **Rate Tier**| `audio`                                |

**Description:** Uploads one or more audio samples to an existing cloned voice to improve quality or add new speaking styles.

**Request Body** (`multipart/form-data`): `audio_files[]` (up to 25 files, each max 10 MB), `description` (string)

**Response:** `\{ "samples": [ \{ "sample_id", "file_name", "mime_type", "size_bytes", "hash" \} ] \}`

---

### 3.5 Delete Voice Sample

| Field        | Value                                              |
|--------------|----------------------------------------------------|
| **Method**   | `DELETE`                                           |
| **Path**     | `/v1/voices/\{voice_id\}/samples/\{sample_id\}`        |
| **Auth**     | Bearer token required                              |
| **Rate Tier**| `standard`                                         |

**Description:** Removes a specific audio sample from a cloned voice.

**Response:** `204 No Content`

---

### 3.6 Search Shared Voices

| Field        | Value                          |
|--------------|--------------------------------|
| **Method**   | `GET`                          |
| **Path**     | `/v1/voices/shared`            |
| **Auth**     | Bearer token required          |
| **Rate Tier**| `standard`                     |

**Description:** Searches the public voice library for voices shared by other users. Supports filtering by language, gender, age, and accent.

**Query Params:** `query`, `language`, `gender`, `age`, `accent`, `page`, `page_size`

**Response:** `\{ "voices": [ \{ "voice_id", "name", "owner_name", "labels", "description", "preview_url", "usage_character_count_1y", "rating" \} ], "total" \}`

---

### 3.7 Clone Voice (Instant)

| Field        | Value                          |
|--------------|--------------------------------|
| **Method**   | `POST`                         |
| **Path**     | `/v1/voices/clone`             |
| **Auth**     | Bearer token required          |
| **Rate Tier**| `audio`                        |

**Description:** Creates an instant voice clone from one or more audio samples. The clone is available within seconds and is suitable for rapid prototyping.

**Request Body** (`multipart/form-data`):

| Field        | Type    | Required | Description                                      |
|--------------|---------|----------|--------------------------------------------------|
| `name`       | string  | Yes      | Display name for the voice                       |
| `files`      | file[]  | Yes      | 1–25 audio samples, each max 10 MB               |
| `description`| string  | No       | Voice description                                |
| `labels`     | object  | No       | Key-value metadata (e.g., `\{"accent": "british"\}`) |

**Response:** `\{ "voice_id", "name", "status": "ready" \}`

---

### 3.8 Clone Voice (Professional)

| Field        | Value                                    |
|--------------|------------------------------------------|
| **Method**   | `POST`                                   |
| **Path**     | `/v1/voices/clone/professional`          |
| **Auth**     | Bearer token required                    |
| **Rate Tier**| `audio`                                  |

**Description:** Initiates a professional voice clone training job. Requires higher-quality audio (30+ minutes) and produces a significantly higher fidelity result. Training takes 10–30 minutes.

**Request Body** (`multipart/form-data`): `name`, `files[]` (30 min+ audio, WAV preferred), `description`, `labels`, `consent_audio` (required: speaker's verbal consent recording)

**Response:** `\{ "voice_id", "training_job_id", "status": "training", "estimated_duration_seconds" \}`

---

### 3.9 Check Voice Training Status

| Field        | Value                                          |
|--------------|------------------------------------------------|
| **Method**   | `GET`                                          |
| **Path**     | `/v1/voices/\{voice_id\}/training-status`        |
| **Auth**     | Bearer token required                          |
| **Rate Tier**| `standard`                                     |

**Description:** Returns the current status of a professional voice clone training job.

**Response:** `\{ "voice_id", "status": "training" | "ready" | "failed", "progress_percent", "error_message" \}`

---

### 3.10 Design Voice

| Field        | Value                        |
|--------------|------------------------------|
| **Method**   | `POST`                       |
| **Path**     | `/v1/voices/design`          |
| **Auth**     | Bearer token required        |
| **Rate Tier**| `audio`                      |

**Description:** Generates a new synthetic voice from a text description and parameter set. Returns multiple voice candidates for preview and selection.

**Request Body** (`application/json`):

| Field         | Type    | Required | Description                                   |
|---------------|---------|----------|-----------------------------------------------|
| `gender`      | string  | Yes      | `male`, `female`, `neutral`                   |
| `age`         | string  | Yes      | `young`, `middle_aged`, `old`                 |
| `accent`      | string  | Yes      | e.g., `american`, `british`, `australian`     |
| `description` | string  | No       | Free-text description of voice character      |
| `loudness`    | float   | No       | 0–1 loudness preference                       |
| `count`       | integer | No       | Number of voice candidates to generate (1–5) |

**Response:** `\{ "voices": [ \{ "generated_voice_id", "name", "preview_url", "description" \} ] \}`

---

### 3.11 Preview Voice Design

| Field        | Value                                 |
|--------------|---------------------------------------|
| **Method**   | `POST`                                |
| **Path**     | `/v1/voices/design/preview`           |
| **Auth**     | Bearer token required                 |
| **Rate Tier**| `audio`                               |

**Description:** Generates a short audio preview for a specific generated voice candidate using custom text.

**Request Body** (`application/json`): `\{ "generated_voice_id": "...", "text": "..." \}`

**Response:** Binary audio (MP3)

---

## 4. Pronunciation Dictionaries

Base path: `/v1/pronunciation-dictionaries`

---

### 4.1 Create Dictionary

| Field        | Value                                      |
|--------------|--------------------------------------------|
| **Method**   | `POST`                                     |
| **Path**     | `/v1/pronunciation-dictionaries`           |
| **Auth**     | Bearer token required                      |
| **Rate Tier**| `standard`                                 |

**Description:** Creates a pronunciation dictionary with custom phoneme rules. Attach dictionaries to TTS requests to control pronunciation of specialized terms, names, and acronyms.

**Request Body** (`application/json`): `\{ "name", "description", "rules": [ \{ "string_to_replace", "phoneme", "alphabet": "ipa" | "cmu" \} ] \}`

**Response:** `\{ "id", "name", "version_id", "created_at", "rule_count" \}`

---

### 4.2 Get Dictionary

| Field        | Value                                              |
|--------------|----------------------------------------------------|
| **Method**   | `GET`                                              |
| **Path**     | `/v1/pronunciation-dictionaries/\{dictionary_id\}`   |
| **Auth**     | Bearer token required                              |
| **Rate Tier**| `standard`                                         |

**Response:** `\{ "id", "name", "description", "version_id", "rules[]", "created_at", "updated_at" \}`

---

### 4.3 Update Dictionary

| Field        | Value                                                    |
|--------------|----------------------------------------------------------|
| **Method**   | `PATCH`                                                  |
| **Path**     | `/v1/pronunciation-dictionaries/\{dictionary_id\}`         |
| **Auth**     | Bearer token required                                    |
| **Rate Tier**| `standard`                                               |

**Description:** Adds, removes, or updates rules in an existing dictionary. Creates a new version on each update.

**Request Body** (`application/json`): `\{ "rules_to_add": [...], "rules_to_remove": ["string_to_replace", ...], "description" \}`

**Response:** `\{ "id", "name", "version_id", "rule_count" \}`

---

### 4.4 Delete Dictionary

| Field        | Value                                                    |
|--------------|---------------------------------------------------------|
| **Method**   | `DELETE`                                                 |
| **Path**     | `/v1/pronunciation-dictionaries/\{dictionary_id\}`         |
| **Auth**     | Bearer token required                                    |
| **Rate Tier**| `standard`                                               |

**Response:** `204 No Content`

---

## 5. Audio Processing

Base path: `/v1/audio`

---

### 5.1 Voice Changer

| Field        | Value                            |
|--------------|----------------------------------|
| **Method**   | `POST`                           |
| **Path**     | `/v1/audio/voice-changer`        |
| **Auth**     | Bearer token required            |
| **Rate Tier**| `audio`                          |

**Description:** Transforms the speaker identity in an audio file to match a target voice, preserving the original speech's prosody, timing, and emotion.

**Request Body** (`multipart/form-data`): `audio` (file), `target_voice_id` (string), `output_format` (string)

**Response:** Binary audio in requested format. Headers: `X-Character-Cost`, `X-Request-Id`

---

### 5.2 Voice Isolator

| Field        | Value                            |
|--------------|----------------------------------|
| **Method**   | `POST`                           |
| **Path**     | `/v1/audio/voice-isolator`       |
| **Auth**     | Bearer token required            |
| **Rate Tier**| `audio`                          |

**Description:** Separates the vocal track from background noise and music in an audio file, returning a clean voice-only recording.

**Request Body** (`multipart/form-data`): `audio` (file, max 500 MB), `output_format`

**Response:** Binary audio (clean vocal track)

---

### 5.3 Sound Effects Generation

| Field        | Value                            |
|--------------|----------------------------------|
| **Method**   | `POST`                           |
| **Path**     | `/v1/audio/sound-effects`        |
| **Auth**     | Bearer token required            |
| **Rate Tier**| `audio`                          |

**Description:** Generates sound effects from a text description using a generative audio model.

**Request Body** (`application/json`): `\{ "text": "...", "duration_seconds": 5, "prompt_influence": 0.3, "output_format": "mp3" \}`

**Response:** Binary audio

---

### 5.4 Music Generation

| Field        | Value                            |
|--------------|----------------------------------|
| **Method**   | `POST`                           |
| **Path**     | `/v1/audio/music`                |
| **Auth**     | Bearer token required            |
| **Rate Tier**| `audio`                          |

**Description:** Generates a music clip from a text prompt, with control over genre, mood, tempo, and duration.

**Request Body** (`application/json`): `\{ "prompt", "duration_seconds", "genre", "mood", "bpm", "output_format" \}`

**Response:** Binary audio

---

## 6. Dubbing

Base path: `/v1/dubbing`

---

### 6.1 Start Dubbing Job

| Field        | Value                   |
|--------------|-------------------------|
| **Method**   | `POST`                  |
| **Path**     | `/v1/dubbing`           |
| **Auth**     | Bearer token required   |
| **Rate Tier**| `audio`                 |

**Description:** Initiates an asynchronous dubbing job that translates and re-vocalizes audio or video content into a target language while preserving speaker identity and lip sync.

**Request Body** (`multipart/form-data`):

| Field                 | Type    | Required | Description                                       |
|-----------------------|---------|----------|---------------------------------------------------|
| `file`                | file    | Yes*     | Video/audio file (MP4, MOV, MP3, WAV; max 1 GB)   |
| `source_url`          | string  | Yes*     | URL of source media (*file or source_url required)|
| `source_language`     | string  | No       | BCP-47 code; auto-detected if omitted             |
| `target_language`     | string  | Yes      | Target language BCP-47 code                       |
| `num_speakers`        | integer | No       | Number of speakers (0 = auto-detect)              |
| `watermark`           | boolean | No       | Add audio watermark (default: false)              |
| `highest_resolution`  | boolean | No       | Request highest video resolution output           |

**Response:** `\{ "dubbing_id", "expected_duration_sec", "status": "queued" \}`

---

### 6.2 Get Dubbing Status

| Field        | Value                                    |
|--------------|------------------------------------------|
| **Method**   | `GET`                                    |
| **Path**     | `/v1/dubbing/\{dubbing_id\}`               |
| **Auth**     | Bearer token required                    |
| **Rate Tier**| `standard`                               |

**Response:** `\{ "dubbing_id", "status": "queued" | "processing" | "dubbed" | "failed", "progress_percent", "error", "created_at", "target_language" \}`

---

### 6.3 Get Dubbing Result

| Field        | Value                                              |
|--------------|----------------------------------------------------|
| **Method**   | `GET`                                              |
| **Path**     | `/v1/dubbing/\{dubbing_id\}/audio/\{language_code\}`   |
| **Auth**     | Bearer token required                              |
| **Rate Tier**| `standard`                                         |

**Description:** Downloads the dubbed audio/video for a specific target language. Only available when status is `dubbed`.

**Response:** Binary video or audio stream

---

### 6.4 Cancel Dubbing Job

| Field        | Value                                    |
|--------------|------------------------------------------|
| **Method**   | `DELETE`                                 |
| **Path**     | `/v1/dubbing/\{dubbing_id\}`               |
| **Auth**     | Bearer token required                    |
| **Rate Tier**| `standard`                               |

**Response:** `204 No Content`

---

## 7. Alignment

Base path: `/v1/alignment`

---

### 7.1 Forced Alignment

| Field        | Value                            |
|--------------|----------------------------------|
| **Method**   | `POST`                           |
| **Path**     | `/v1/alignment/forced`           |
| **Auth**     | Bearer token required            |
| **Rate Tier**| `audio`                          |

**Description:** Aligns a provided transcript to its corresponding audio, producing precise word- and phoneme-level timestamps. Useful for subtitle generation, karaoke, and animation triggering.

**Request Body** (`multipart/form-data`): `audio` (file), `transcript` (string), `language_code` (string), `alignment_granularity` (`word` | `phoneme`)

**Response** (`application/json`): `\{ "alignment": [ \{ "text", "start_time", "end_time", "confidence" \} ], "request_id" \}`

---

## 8. Agents

Base path: `/v1/agents`

---

### 8.1 Create Agent

| Field        | Value               |
|--------------|---------------------|
| **Method**   | `POST`              |
| **Path**     | `/v1/agents`        |
| **Auth**     | Bearer token        |
| **Rate Tier**| `standard`          |

**Request Body:** `\{ "name", "system_prompt", "voice_id", "model_id", "language", "first_message", "response_delay_ms", "turn_detection": \{ "type", "silence_duration_ms" \} \}`

**Response:** `\{ "agent_id", "name", "status": "active", "created_at" \}`

---

### 8.2 Get Agent

| Field        | Value                       |
|--------------|-----------------------------|
| **Method**   | `GET`                       |
| **Path**     | `/v1/agents/\{agent_id\}`     |
| **Auth**     | Bearer token                |
| **Rate Tier**| `standard`                  |

**Response:** Full agent configuration object including `tools[]`, `knowledge_base_ids[]`, `guardrails`, `widget_config`

---

### 8.3 Update Agent

| Field        | Value                       |
|--------------|-----------------------------|
| **Method**   | `PATCH`                     |
| **Path**     | `/v1/agents/\{agent_id\}`     |
| **Auth**     | Bearer token                |
| **Rate Tier**| `standard`                  |

**Request Body:** Partial agent configuration (any fields from create)

**Response:** Updated agent object

---

### 8.4 Delete Agent

| Field        | Value                       |
|--------------|-----------------------------|
| **Method**   | `DELETE`                    |
| **Path**     | `/v1/agents/\{agent_id\}`     |
| **Auth**     | Bearer token                |
| **Rate Tier**| `standard`                  |

**Response:** `204 No Content`

---

### 8.5 List Agents

| Field        | Value         |
|--------------|---------------|
| **Method**   | `GET`         |
| **Path**     | `/v1/agents`  |
| **Auth**     | Bearer token  |
| **Rate Tier**| `standard`    |

**Query Params:** `page`, `page_size`, `status`

**Response:** `\{ "agents": [...], "total", "page", "page_size" \}`

---

### 8.6 Create Agent Tool

| Field        | Value                              |
|--------------|------------------------------------|
| **Method**   | `POST`                             |
| **Path**     | `/v1/agents/\{agent_id\}/tools`      |
| **Auth**     | Bearer token                       |
| **Rate Tier**| `standard`                         |

**Request Body:** `\{ "name", "description", "type": "webhook" | "client", "webhook_config": \{ "url", "method", "headers", "auth" \}, "parameters_schema": \{...\} \}`

**Response:** `\{ "tool_id", "name", "type", "created_at" \}`

---

### 8.7 Update Agent Tool

| Field        | Value                                          |
|--------------|------------------------------------------------|
| **Method**   | `PATCH`                                        |
| **Path**     | `/v1/agents/\{agent_id\}/tools/\{tool_id\}`        |
| **Auth**     | Bearer token                                   |
| **Rate Tier**| `standard`                                     |

**Response:** Updated tool object

---

### 8.8 Delete Agent Tool

| Field        | Value                                          |
|--------------|------------------------------------------------|
| **Method**   | `DELETE`                                       |
| **Path**     | `/v1/agents/\{agent_id\}/tools/\{tool_id\}`        |
| **Auth**     | Bearer token                                   |
| **Rate Tier**| `standard`                                     |

**Response:** `204 No Content`

---

### 8.9 Add Knowledge Base Document

| Field        | Value                                         |
|--------------|-----------------------------------------------|
| **Method**   | `POST`                                        |
| **Path**     | `/v1/agents/\{agent_id\}/knowledge-base`        |
| **Auth**     | Bearer token                                  |
| **Rate Tier**| `standard`                                    |

**Request Body** (`multipart/form-data`): `file` (PDF, TXT, DOCX, MD; max 50 MB), `name`, `description`

**Response:** `\{ "document_id", "name", "status": "indexing" | "ready" \}`

---

### 8.10 Delete Knowledge Base Document

| Field        | Value                                                         |
|--------------|---------------------------------------------------------------|
| **Method**   | `DELETE`                                                      |
| **Path**     | `/v1/agents/\{agent_id\}/knowledge-base/\{document_id\}`          |
| **Auth**     | Bearer token                                                  |
| **Rate Tier**| `standard`                                                    |

**Response:** `204 No Content`

---

### 8.11 Update Agent Guardrails

| Field        | Value                                    |
|--------------|------------------------------------------|
| **Method**   | `PUT`                                    |
| **Path**     | `/v1/agents/\{agent_id\}/guardrails`       |
| **Auth**     | Bearer token                             |
| **Rate Tier**| `standard`                               |

**Request Body:** `\{ "topic_restrictions": [ \{ "topic", "rule": "block" | "redirect" \} ], "profanity_filter": true, "max_turn_duration_seconds": 120 \}`

**Response:** Updated guardrails object

---

### 8.12 Get Widget Configuration / Signed URL

| Field        | Value                                      |
|--------------|--------------------------------------------|
| **Method**   | `GET`                                      |
| **Path**     | `/v1/agents/\{agent_id\}/widget`             |
| **Auth**     | Bearer token                               |
| **Rate Tier**| `standard`                                 |

**Description:** Returns the embeddable widget configuration and a signed URL for unauthenticated browser-based widget embedding. The signed URL expires in 1 hour.

**Response:** `\{ "widget_config": \{ "theme", "position", "welcome_message" \}, "signed_url", "expires_at" \}`

---

## 9. Agent Conversations

Base path: `/v1/agents/\{agent_id\}/conversations`

---

### 9.1 WebSocket Start Conversation

| Field        | Value                                                                  |
|--------------|------------------------------------------------------------------------|
| **Method**   | `WebSocket`                                                            |
| **Path**     | `wss://api.sawt.ai/v1/agents/\{agent_id\}/conversations/ws`             |
| **Auth**     | Query param `?api_key=<key>` or `?signed_url_token=<token>`            |
| **Rate Tier**| `streaming`                                                            |

**Description:** Opens a real-time bidirectional audio conversation with an agent. Client streams microphone audio; server streams synthesized voice responses and optional metadata events.

**Client → Server**: Binary PCM audio frames + JSON control messages (`\{ "type": "interrupt" \}`, `\{ "type": "end_call" \}`)

**Server → Client**: Binary audio frames + JSON event messages:
- `\{ "type": "agent_response", "text": "..." \}`
- `\{ "type": "user_transcript", "text": "..." \}`
- `\{ "type": "tool_call", "tool_name": "...", "input": \{...\} \}`
- `\{ "type": "tool_result", "tool_name": "...", "result": \{...\} \}`
- `\{ "type": "conversation_end", "reason": "..." \}`

---

### 9.2 List Conversations

| Field        | Value                                       |
|--------------|---------------------------------------------|
| **Method**   | `GET`                                       |
| **Path**     | `/v1/agents/\{agent_id\}/conversations`       |
| **Auth**     | Bearer token                                |
| **Rate Tier**| `standard`                                  |

**Query Params:** `page`, `page_size`, `from_date`, `to_date`, `status`

**Response:** `\{ "conversations": [ \{ "conversation_id", "started_at", "ended_at", "duration_seconds", "turn_count", "status" \} ], "total" \}`

---

### 9.3 Get Conversation

| Field        | Value                                                          |
|--------------|----------------------------------------------------------------|
| **Method**   | `GET`                                                          |
| **Path**     | `/v1/agents/\{agent_id\}/conversations/\{conversation_id\}`        |
| **Auth**     | Bearer token                                                   |
| **Rate Tier**| `standard`                                                     |

**Response:** `\{ "conversation_id", "agent_id", "started_at", "ended_at", "duration_seconds", "metadata", "turn_count" \}`

---

### 9.4 Get Conversation Transcript

| Field        | Value                                                                      |
|--------------|----------------------------------------------------------------------------|
| **Method**   | `GET`                                                                      |
| **Path**     | `/v1/agents/\{agent_id\}/conversations/\{conversation_id\}/transcript`         |
| **Auth**     | Bearer token                                                               |
| **Rate Tier**| `standard`                                                                 |

**Response:** `\{ "turns": [ \{ "role": "user" | "agent", "text", "timestamp", "audio_url", "tool_calls": [...] \} ] \}`

---

## 10. Agent Phone

Base path: `/v1/agents/\{agent_id\}/phone`

---

### 10.1 List Phone Numbers

| Field        | Value                                      |
|--------------|--------------------------------------------|
| **Method**   | `GET`                                      |
| **Path**     | `/v1/agents/\{agent_id\}/phone/numbers`      |
| **Auth**     | Bearer token                               |
| **Rate Tier**| `standard`                                 |

**Response:** `\{ "numbers": [ \{ "phone_number", "country_code", "type": "local" | "toll_free", "provisioned_at", "status" \} ] \}`

---

### 10.2 Provision Phone Number

| Field        | Value                                      |
|--------------|--------------------------------------------|
| **Method**   | `POST`                                     |
| **Path**     | `/v1/agents/\{agent_id\}/phone/numbers`      |
| **Auth**     | Bearer token                               |
| **Rate Tier**| `standard`                                 |

**Request Body:** `\{ "country_code": "US", "type": "local" | "toll_free", "area_code": "415" \}`

**Response:** `\{ "phone_number", "country_code", "type", "provisioned_at", "monthly_cost_usd" \}`

---

### 10.3 Release Phone Number

| Field        | Value                                                     |
|--------------|-----------------------------------------------------------|
| **Method**   | `DELETE`                                                  |
| **Path**     | `/v1/agents/\{agent_id\}/phone/numbers/\{phone_number\}`      |
| **Auth**     | Bearer token                                              |
| **Rate Tier**| `standard`                                                |

**Response:** `204 No Content`

---

## 11. Agent Evaluation

Base path: `/v1/agents/\{agent_id\}/evaluations`

---

### 11.1 Run Evaluation

| Field        | Value                                       |
|--------------|---------------------------------------------|
| **Method**   | `POST`                                      |
| **Path**     | `/v1/agents/\{agent_id\}/evaluations`         |
| **Auth**     | Bearer token                                |
| **Rate Tier**| `standard`                                  |

**Description:** Runs an automated evaluation of the agent against a test scenario set. Evaluates response quality, tool usage accuracy, and guardrail compliance.

**Request Body:** `\{ "scenario_set_id", "num_turns", "metrics": ["coherence", "tool_accuracy", "guardrail_compliance"], "voice_quality_eval": true \}`

**Response:** `\{ "evaluation_id", "status": "running", "started_at" \}`

---

### 11.2 List Evaluations

| Field        | Value                                       |
|--------------|---------------------------------------------|
| **Method**   | `GET`                                       |
| **Path**     | `/v1/agents/\{agent_id\}/evaluations`         |
| **Auth**     | Bearer token                                |
| **Rate Tier**| `standard`                                  |

**Response:** `\{ "evaluations": [ \{ "evaluation_id", "status", "started_at", "completed_at", "overall_score" \} ] \}`

---

### 11.3 Get Evaluation Results

| Field        | Value                                                        |
|--------------|--------------------------------------------------------------|
| **Method**   | `GET`                                                        |
| **Path**     | `/v1/agents/\{agent_id\}/evaluations/\{evaluation_id\}`          |
| **Auth**     | Bearer token                                                 |
| **Rate Tier**| `standard`                                                   |

**Response:** `\{ "evaluation_id", "overall_score", "metrics": \{ "coherence", "tool_accuracy", "guardrail_compliance" \}, "scenarios": [ \{ "scenario_id", "transcript", "scores", "failures" \} ] \}`

---

## 12. Meeting Rooms

Base path: `/v1/meetings`

---

### 12.1 Create Meeting Room

| Field        | Value              |
|--------------|--------------------|
| **Method**   | `POST`             |
| **Path**     | `/v1/meetings`     |
| **Auth**     | Bearer token       |
| **Rate Tier**| `standard`         |

**Request Body:** `\{ "name", "description", "max_participants", "scheduled_at", "duration_minutes", "recording_enabled", "transcript_enabled" \}`

**Response:** `\{ "room_id", "name", "status": "scheduled", "join_url", "created_at" \}`

---

### 12.2 Get Meeting Room

| Field        | Value                          |
|--------------|--------------------------------|
| **Method**   | `GET`                          |
| **Path**     | `/v1/meetings/\{room_id\}`       |
| **Auth**     | Bearer token                   |
| **Rate Tier**| `standard`                     |

**Response:** Full room object including `participants[]`, `agents[]`, `status`, `settings`

---

### 12.3 Update Meeting Room

| Field        | Value                          |
|--------------|--------------------------------|
| **Method**   | `PATCH`                        |
| **Path**     | `/v1/meetings/\{room_id\}`       |
| **Auth**     | Bearer token                   |
| **Rate Tier**| `standard`                     |

**Response:** Updated room object

---

### 12.4 Delete Meeting Room

| Field        | Value                          |
|--------------|--------------------------------|
| **Method**   | `DELETE`                       |
| **Path**     | `/v1/meetings/\{room_id\}`       |
| **Auth**     | Bearer token                   |
| **Rate Tier**| `standard`                     |

**Response:** `204 No Content`

---

### 12.5 Add Agent to Meeting

| Field        | Value                                   |
|--------------|-----------------------------------------|
| **Method**   | `POST`                                  |
| **Path**     | `/v1/meetings/\{room_id\}/agents`         |
| **Auth**     | Bearer token                            |
| **Rate Tier**| `standard`                              |

**Request Body:** `\{ "agent_id", "role": "participant" | "moderator" | "translator", "language" \}`

**Response:** `\{ "room_agent_id", "agent_id", "role", "added_at" \}`

---

### 12.6 Remove Agent from Meeting

| Field        | Value                                              |
|--------------|----------------------------------------------------|
| **Method**   | `DELETE`                                           |
| **Path**     | `/v1/meetings/\{room_id\}/agents/\{room_agent_id\}`    |
| **Auth**     | Bearer token                                       |
| **Rate Tier**| `standard`                                         |

**Response:** `204 No Content`

---

### 12.7 Start Meeting Session

| Field        | Value                                   |
|--------------|-----------------------------------------|
| **Method**   | `POST`                                  |
| **Path**     | `/v1/meetings/\{room_id\}/start`          |
| **Auth**     | Bearer token                            |
| **Rate Tier**| `standard`                              |

**Response:** `\{ "room_id", "status": "active", "started_at", "join_url" \}`

---

### 12.8 Join Meeting (WebSocket)

| Field        | Value                                                         |
|--------------|---------------------------------------------------------------|
| **Method**   | `WebSocket`                                                   |
| **Path**     | `wss://api.sawt.ai/v1/meetings/\{room_id\}/join`               |
| **Auth**     | Query param `?api_key=<key>` or `?participant_token=<token>`  |
| **Rate Tier**| `streaming`                                                   |

**Description:** Real-time audio participation in a meeting room. Each participant's audio is mixed server-side with spatial audio positioning.

**Client → Server**: Binary audio (PCM 48kHz stereo) + control JSON frames

**Server → Client**: Mixed audio stream + participant events:
- `\{ "type": "participant_joined", "participant_id", "name" \}`
- `\{ "type": "participant_left", "participant_id" \}`
- `\{ "type": "agent_speaking", "agent_id", "text" \}`
- `\{ "type": "transcript_update", "speaker", "text", "timestamp" \}`

---

### 12.9 Meeting Controls

| Field        | Value                                     |
|--------------|-------------------------------------------|
| **Method**   | `POST`                                    |
| **Path**     | `/v1/meetings/\{room_id\}/controls`         |
| **Auth**     | Bearer token                              |
| **Rate Tier**| `standard`                                |

**Request Body:** `\{ "action": "mute_participant" | "kick_participant" | "start_recording" | "stop_recording" | "toggle_transcript", "target_participant_id": "..." \}`

**Response:** `\{ "success": true, "action", "applied_at" \}`

---

### 12.10 End Meeting Session

| Field        | Value                                   |
|--------------|-----------------------------------------|
| **Method**   | `POST`                                  |
| **Path**     | `/v1/meetings/\{room_id\}/end`            |
| **Auth**     | Bearer token                            |
| **Rate Tier**| `standard`                              |

**Response:** `\{ "room_id", "status": "ended", "ended_at", "duration_seconds" \}`

---

### 12.11 Get Meeting Transcript

| Field        | Value                                          |
|--------------|------------------------------------------------|
| **Method**   | `GET`                                          |
| **Path**     | `/v1/meetings/\{room_id\}/transcript`            |
| **Auth**     | Bearer token                                   |
| **Rate Tier**| `standard`                                     |

**Response:** `\{ "room_id", "turns": [ \{ "speaker", "text", "timestamp", "duration_ms" \} ], "language" \}`

---

### 12.12 Get Meeting Analytics

| Field        | Value                                          |
|--------------|------------------------------------------------|
| **Method**   | `GET`                                          |
| **Path**     | `/v1/meetings/\{room_id\}/analytics`             |
| **Auth**     | Bearer token                                   |
| **Rate Tier**| `analytics`                                    |

**Response:** `\{ "room_id", "duration_seconds", "participant_count", "talk_time_by_participant": \{...\}, "agent_intervention_count", "audio_quality_score" \}`

---

## 13. Workspaces

Base path: `/v1/workspaces`

---

### 13.1 Create Workspace

| Field        | Value                  |
|--------------|------------------------|
| **Method**   | `POST`                 |
| **Path**     | `/v1/workspaces`       |
| **Auth**     | Bearer token           |
| **Rate Tier**| `admin`                |

**Request Body:** `\{ "name", "plan": "starter" | "growth" | "enterprise", "billing_email" \}`

**Response:** `\{ "workspace_id", "name", "plan", "created_at", "owner_id" \}`

---

### 13.2 Get Workspace

| Field        | Value                                |
|--------------|--------------------------------------|
| **Method**   | `GET`                                |
| **Path**     | `/v1/workspaces/\{workspace_id\}`      |
| **Auth**     | Bearer token                         |
| **Rate Tier**| `admin`                              |

**Response:** Full workspace object including `members[]`, `usage_summary`, `plan_details`

---

### 13.3 Update Workspace

| Field        | Value                                |
|--------------|--------------------------------------|
| **Method**   | `PATCH`                              |
| **Path**     | `/v1/workspaces/\{workspace_id\}`      |
| **Auth**     | Bearer token (admin role)            |
| **Rate Tier**| `admin`                              |

**Response:** Updated workspace object

---

### 13.4 Delete Workspace

| Field        | Value                                |
|--------------|--------------------------------------|
| **Method**   | `DELETE`                             |
| **Path**     | `/v1/workspaces/\{workspace_id\}`      |
| **Auth**     | Bearer token (owner role)            |
| **Rate Tier**| `admin`                              |

**Response:** `204 No Content`

---

### 13.5 Manage Workspace Members

| Field        | Value                                              |
|--------------|----------------------------------------------------|
| **Method**   | `POST` / `PATCH` / `DELETE`                        |
| **Path**     | `/v1/workspaces/\{workspace_id\}/members`            |
| **Auth**     | Bearer token (admin role)                          |
| **Rate Tier**| `admin`                                            |

**POST Request Body:** `\{ "user_id", "role": "admin" | "developer" | "viewer" \}`  
**PATCH Request Body:** `\{ "user_id", "role" \}`  
**DELETE Query Param:** `?user_id=<id>`

---

### 13.6 Create Workspace Invitation

| Field        | Value                                              |
|--------------|----------------------------------------------------|
| **Method**   | `POST`                                             |
| **Path**     | `/v1/workspaces/\{workspace_id\}/invitations`        |
| **Auth**     | Bearer token (admin role)                          |
| **Rate Tier**| `admin`                                            |

**Request Body:** `\{ "email", "role": "admin" | "developer" | "viewer" \}`

**Response:** `\{ "invitation_id", "email", "role", "expires_at", "invite_url" \}`

---

## 14. API Keys

Base path: `/v1/api-keys`

---

### 14.1 Create API Key

| Field        | Value            |
|--------------|------------------|
| **Method**   | `POST`           |
| **Path**     | `/v1/api-keys`   |
| **Auth**     | Bearer token     |
| **Rate Tier**| `admin`          |

**Request Body:** `\{ "name", "scopes": ["tts:read", "tts:write", "agents:read", ...], "expires_at" \}`

**Response:** `\{ "key_id", "key": "sk_...", "name", "scopes", "created_at", "expires_at" \}` ⚠️ The key value is only shown once.

---

### 14.2 List API Keys

| Field        | Value            |
|--------------|------------------|
| **Method**   | `GET`            |
| **Path**     | `/v1/api-keys`   |
| **Auth**     | Bearer token     |
| **Rate Tier**| `admin`          |

**Response:** `\{ "keys": [ \{ "key_id", "name", "scopes", "last_used_at", "created_at", "expires_at", "status" \} ] \}`

---

### 14.3 Revoke API Key

| Field        | Value                        |
|--------------|------------------------------|
| **Method**   | `DELETE`                     |
| **Path**     | `/v1/api-keys/\{key_id\}`      |
| **Auth**     | Bearer token                 |
| **Rate Tier**| `admin`                      |

**Response:** `204 No Content`

---

### 14.4 Rotate API Key

| Field        | Value                               |
|--------------|-------------------------------------|
| **Method**   | `POST`                              |
| **Path**     | `/v1/api-keys/\{key_id\}/rotate`      |
| **Auth**     | Bearer token                        |
| **Rate Tier**| `admin`                             |

**Description:** Revokes the existing key and issues a new one with the same scopes and settings.

**Response:** `\{ "key_id", "key": "sk_...", "name", "scopes", "created_at" \}` ⚠️ New key shown only once.

---

## 15. Billing

Base path: `/v1/billing`

---

### 15.1 Get Usage Summary

| Field        | Value                     |
|--------------|---------------------------|
| **Method**   | `GET`                     |
| **Path**     | `/v1/billing/usage`       |
| **Auth**     | Bearer token              |
| **Rate Tier**| `admin`                   |

**Query Params:** `period` (`current_month`, `last_month`), `workspace_id`

**Response:** `\{ "characters_used", "characters_limit", "audio_minutes_used", "agent_minutes_used", "period_start", "period_end" \}`

---

### 15.2 Get Balance

| Field        | Value                     |
|--------------|---------------------------|
| **Method**   | `GET`                     |
| **Path**     | `/v1/billing/balance`     |
| **Auth**     | Bearer token              |
| **Rate Tier**| `admin`                   |

**Response:** `\{ "balance_usd", "currency", "auto_recharge_enabled", "auto_recharge_threshold_usd", "auto_recharge_amount_usd" \}`

---

### 15.3 List Invoices

| Field        | Value                     |
|--------------|---------------------------|
| **Method**   | `GET`                     |
| **Path**     | `/v1/billing/invoices`    |
| **Auth**     | Bearer token              |
| **Rate Tier**| `admin`                   |

**Response:** `\{ "invoices": [ \{ "invoice_id", "amount_usd", "status", "period_start", "period_end", "pdf_url" \} ] \}`

---

### 15.4 Subscribe to Plan

| Field        | Value                       |
|--------------|-----------------------------|
| **Method**   | `POST`                      |
| **Path**     | `/v1/billing/subscribe`     |
| **Auth**     | Bearer token                |
| **Rate Tier**| `admin`                     |

**Request Body:** `\{ "plan_id", "billing_cycle": "monthly" | "annual", "payment_method_id" \}`

**Response:** `\{ "subscription_id", "plan_id", "status": "active", "current_period_end" \}`

---

### 15.5 Update Plan

| Field        | Value                          |
|--------------|--------------------------------|
| **Method**   | `PATCH`                        |
| **Path**     | `/v1/billing/subscription`     |
| **Auth**     | Bearer token                   |
| **Rate Tier**| `admin`                        |

**Request Body:** `\{ "plan_id" \}` (upgrade/downgrade)

**Response:** Updated subscription object

---

### 15.6 Manage Payment Methods

| Field        | Value                               |
|--------------|-------------------------------------|
| **Method**   | `GET` / `POST` / `DELETE`           |
| **Path**     | `/v1/billing/payment-methods`       |
| **Auth**     | Bearer token                        |
| **Rate Tier**| `admin`                             |

**POST Request Body:** `\{ "stripe_payment_method_id", "set_as_default": true \}`

**Response:** `\{ "payment_methods": [ \{ "id", "type", "last4", "brand", "exp_month", "exp_year", "is_default" \} ] \}`

---

## 16. Webhooks

Base path: `/v1/webhooks`

---

### 16.1 Create Webhook

| Field        | Value              |
|--------------|--------------------|
| **Method**   | `POST`             |
| **Path**     | `/v1/webhooks`     |
| **Auth**     | Bearer token       |
| **Rate Tier**| `standard`         |

**Request Body:** `\{ "url", "events": ["tts.completed", "voice.training.completed", "dubbing.completed", "agent.conversation.ended", "meeting.ended", ...], "secret", "active": true \}`

**Response:** `\{ "webhook_id", "url", "events", "created_at", "status" \}`

---

### 16.2 List Webhooks

| Field        | Value              |
|--------------|--------------------|
| **Method**   | `GET`              |
| **Path**     | `/v1/webhooks`     |
| **Auth**     | Bearer token       |
| **Rate Tier**| `standard`         |

**Response:** `\{ "webhooks": [ \{ "webhook_id", "url", "events", "status", "last_triggered_at" \} ] \}`

---

### 16.3 Update / Delete Webhook

| Field        | Value                              |
|--------------|------------------------------------|
| **Method**   | `PATCH` / `DELETE`                 |
| **Path**     | `/v1/webhooks/\{webhook_id\}`        |
| **Auth**     | Bearer token                       |
| **Rate Tier**| `standard`                         |

**PATCH Request Body:** `\{ "url", "events", "active" \}` (partial update)  
**DELETE Response:** `204 No Content`

---

### 16.4 Test Webhook

| Field        | Value                                   |
|--------------|-----------------------------------------|
| **Method**   | `POST`                                  |
| **Path**     | `/v1/webhooks/\{webhook_id\}/test`        |
| **Auth**     | Bearer token                            |
| **Rate Tier**| `standard`                              |

**Description:** Sends a synthetic test event to the webhook endpoint and returns the delivery result.

**Request Body:** `\{ "event": "tts.completed" \}`

**Response:** `\{ "success": true, "http_status": 200, "response_body": "...", "latency_ms": 45 \}`

---

### 16.5 Get Webhook Delivery Log

| Field        | Value                                       |
|--------------|---------------------------------------------|
| **Method**   | `GET`                                       |
| **Path**     | `/v1/webhooks/\{webhook_id\}/deliveries`      |
| **Auth**     | Bearer token                                |
| **Rate Tier**| `standard`                                  |

**Query Params:** `page`, `page_size`, `status` (`success`, `failed`)

**Response:** `\{ "deliveries": [ \{ "delivery_id", "event", "http_status", "response_body", "latency_ms", "delivered_at", "attempts" \} ] \}`

---

## 17. Usage Analytics

Base path: `/v1/analytics`

---

### 17.1 Usage Summary

| Field        | Value                            |
|--------------|----------------------------------|
| **Method**   | `GET`                            |
| **Path**     | `/v1/analytics/usage/summary`    |
| **Auth**     | Bearer token                     |
| **Rate Tier**| `analytics`                      |

**Query Params:** `from_date`, `to_date`, `workspace_id`, `granularity` (`day`, `week`, `month`)

**Response:** `\{ "summary": \{ "total_characters", "total_audio_minutes", "total_agent_minutes", "total_meeting_minutes", "api_calls" \}, "time_series": [ \{ "date", "characters", "audio_minutes", "agent_minutes" \} ] \}`

---

### 17.2 Usage Breakdown

| Field        | Value                              |
|--------------|------------------------------------|
| **Method**   | `GET`                              |
| **Path**     | `/v1/analytics/usage/breakdown`    |
| **Auth**     | Bearer token                       |
| **Rate Tier**| `analytics`                        |

**Query Params:** `from_date`, `to_date`, `group_by` (`voice_id`, `model_id`, `api_key`, `user_id`)

**Response:** `\{ "breakdown": [ \{ "group_key", "group_value", "characters", "audio_minutes", "api_calls", "cost_usd" \} ] \}`

---

### 17.3 Export Usage as CSV

| Field        | Value                          |
|--------------|--------------------------------|
| **Method**   | `GET`                          |
| **Path**     | `/v1/analytics/usage/export`   |
| **Auth**     | Bearer token                   |
| **Rate Tier**| `analytics`                    |

**Query Params:** `from_date`, `to_date`, `format` (`csv`), `group_by`

**Response:** `text/csv` download stream with columns matching the breakdown response fields.

---

*End of API Specification Overview*  
*For SDK usage patterns and code examples, see [SDK Strategy](./sdk-strategy.md)*  
*For authentication architecture decisions, see ADR-003*  
*For rate limiting design, see ADR-007*
