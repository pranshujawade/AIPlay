---
sidebar_position: 1
title: "API Design Guidelines"
---

# API Design Guidelines

**Project:** Sautify – Arabic AI Voice Platform  
**Version:** 1.0  
**Date:** 2026-03-12  
**Status:** Approved

---

## Table of Contents

1. [API Principles](#1-api-principles)
2. [URL Structure](#2-url-structure)
3. [HTTP Methods](#3-http-methods)
4. [Request & Response Format](#4-request--response-format)
5. [Authentication](#5-authentication)
6. [Pagination](#6-pagination)
7. [Filtering & Sorting](#7-filtering--sorting)
8. [Error Response Format](#8-error-response-format)
9. [Error Codes Catalog](#9-error-codes-catalog)
10. [Rate Limit Headers](#10-rate-limit-headers)
11. [Idempotency](#11-idempotency)
12. [Versioning Strategy](#12-versioning-strategy)
13. [Streaming Responses](#13-streaming-responses)
14. [Webhook Delivery Format](#14-webhook-delivery-format)

---

## 1. API Principles

The Sautify API is built on a set of core principles that ensure a consistent, developer-friendly, and production-ready experience. Every endpoint, response structure, and design decision must align with these principles.

### 1.1 RESTful & Resource-Oriented

The API models domain objects as **resources** — voices, speech jobs, transcriptions, agents, projects — and exposes them through a consistent URL hierarchy. Resources are nouns, not verbs. Actions are expressed through HTTP methods, not URL paths.

```
# Correct — resource-oriented
POST /v1/speech-jobs

# Incorrect — verb in URL
POST /v1/create-speech-job
```

### 1.2 Consistent

Every endpoint follows the same conventions for:
- URL casing (kebab-case)
- JSON field casing (camelCase)
- Date/time representation (ISO 8601 with UTC timezone)
- ID format (prefixed, URL-safe strings: `voice_xxxxxxxx`, `job_xxxxxxxx`)
- Boolean fields (simple `true`/`false`, never `1`/`0` or `"yes"`/`"no"`)

### 1.3 Predictable

Developers should be able to guess how an endpoint behaves based on existing patterns. Given a `GET /v1/voices` list endpoint, a developer can infer that:
- `GET /v1/voices/\{voiceId\}` retrieves a single voice
- `POST /v1/voices` creates a voice
- `PATCH /v1/voices/\{voiceId\}` updates it
- `DELETE /v1/voices/\{voiceId\}` removes it

### 1.4 Backwards-Compatible

All changes to the API **must not break existing integrations**. The following are considered **non-breaking changes** and can be made to any version:
- Adding new optional request fields
- Adding new response fields
- Adding new optional query parameters
- Adding new error codes to the catalog
- Expanding enum values (with care)

The following are **breaking changes** and require a new API version:
- Removing or renaming fields
- Changing field types
- Changing HTTP method or URL structure
- Making optional fields required
- Changing error code semantics

### 1.5 Secure by Default

- All endpoints require authentication unless explicitly documented as public
- API keys are never logged or returned in full after creation
- All communication is over HTTPS only
- Sensitive fields (API keys, webhook secrets) are write-only — they are never returned in GET responses

---

## 2. URL Structure

### 2.1 Base URL

```
https://api.sautify.com
```

### 2.2 URL Patterns

| Pattern | Description | Example |
|---|---|---|
| `/v1/\{resource\}` | Collection — list or create | `/v1/voices` |
| `/v1/\{resource\}/\{id\}` | Single resource — retrieve, update, delete | `/v1/voices/voice_abc123` |
| `/v1/\{resource\}/\{id\}/\{sub-resource\}` | Sub-resource collection | `/v1/voices/voice_abc123/samples` |
| `/v1/\{resource\}/\{id\}/\{sub-resource\}/\{subId\}` | Single sub-resource | `/v1/voices/voice_abc123/samples/sample_xyz` |

### 2.3 URL Casing Rules

- **URL path segments**: `kebab-case` (all lowercase, hyphens as separators)
- **URL path parameters**: `camelCase` in documentation, but the actual ID values are opaque strings
- **Query parameter names**: `camelCase`
- **JSON body field names**: `camelCase`

```
# URL — kebab-case
GET /v1/speech-jobs/job_abc123/audio-segments

# Query params — camelCase
GET /v1/voices?voiceStyle=conversational&maxResults=20

# JSON body — camelCase
{
  "voiceId": "voice_abc123",
  "outputFormat": "mp3_44100_128",
  "voiceSettings": { "stability": 0.8 }
}
```

### 2.4 Resource Naming

Resources are always **plural nouns** in the URL path, even when referring to a single resource.

```
/v1/voices          (not /v1/voice)
/v1/speech-jobs     (not /v1/speechJob)
/v1/transcriptions  (not /v1/transcription)
/v1/agents          (not /v1/agent)
```

---

## 3. HTTP Methods

Sautify uses a deliberate subset of HTTP methods. `PUT` is **not used** — partial updates use `PATCH` exclusively.

### 3.1 Method Summary

| Method | Usage | Body | Idempotent |
|---|---|---|---|
| `GET` | Retrieve resource(s) | None | Yes |
| `POST` | Create a resource or trigger an action | JSON | No (use Idempotency-Key) |
| `PATCH` | Partially update a resource | JSON (partial) | Yes |
| `DELETE` | Remove a resource | None | Yes |

### 3.2 GET — List & Retrieve

`GET /v1/voices` returns a paginated list. `GET /v1/voices/\{voiceId\}` returns a single object.

GET requests **never have a request body**. All filter/sort/pagination parameters are passed as query parameters.

### 3.3 POST — Create & Actions

`POST` creates new resources or triggers actions that don't fit the CRUD model.

```
POST /v1/speech-jobs            # create a speech synthesis job
POST /v1/voices/{voiceId}/clone # trigger a voice clone action
POST /v1/agents/{agentId}/start # start an agent session
```

### 3.4 PATCH — Partial Update

`PATCH` updates only the fields provided in the request body. Fields omitted from the body are **not modified**. This eliminates the need to fetch-then-replace.

```json
// Only updates the name — all other fields unchanged
PATCH /v1/voices/voice_abc123
{
  "name": "New Voice Name"
}
```

### 3.5 DELETE — Remove

`DELETE` removes a resource. On success, returns `204 No Content` with no body. Attempting to delete a non-existent resource returns `404`.

---

## 4. Request & Response Format

### 4.1 Content Type

All request bodies and responses use JSON:

```
Content-Type: application/json
Accept: application/json
```

For audio download endpoints, the client can negotiate the audio format via the `Accept` header:

```
Accept: audio/mpeg          # MP3
Accept: audio/ogg           # Ogg Vorbis
Accept: audio/wav           # WAV (PCM)
Accept: audio/opus          # Opus in WebM container
Accept: audio/aac           # AAC
```

If no `Accept` header is provided, the server defaults to `audio/mpeg`.

### 4.2 Request Body

```json
POST /v1/speech-jobs
Content-Type: application/json

{
  "text": "مرحباً بك في منصة صوتيفاي",
  "voiceId": "voice_ar_SA_001",
  "outputFormat": "mp3_44100_128",
  "voiceSettings": {
    "stability": 0.75,
    "similarityBoost": 0.85,
    "style": 0.5,
    "useSpeakerBoost": true
  },
  "language": "ar-SA",
  "modelId": "sautify-arabic-v2"
}
```

### 4.3 Successful Response Structure

All successful responses use the same envelope:

```json
{
  "data": { ... },       // The requested/created resource
  "meta": { ... }        // Optional metadata (pagination, request_id, etc.)
}
```

Single resource example:

```json
GET /v1/voices/voice_ar_SA_001
HTTP/1.1 200 OK
Content-Type: application/json

{
  "data": {
    "id": "voice_ar_SA_001",
    "name": "Layla",
    "language": "ar-SA",
    "gender": "female",
    "accent": "gulf",
    "style": ["conversational", "news"],
    "previewUrl": "https://cdn.sautify.com/previews/voice_ar_SA_001.mp3",
    "createdAt": "2026-01-15T10:00:00Z",
    "updatedAt": "2026-02-20T14:30:00Z"
  }
}
```

### 4.4 Date & Time

All timestamps use **ISO 8601** format in **UTC**:

```
"createdAt": "2026-03-12T08:45:00Z"
```

Never use Unix timestamps in JSON responses. Unix timestamps may appear as query parameters for range filters.

### 4.5 Null vs Omitted Fields

- A field set to `null` means the field exists but has no value
- An omitted field means the field does not apply to this resource
- Clients should treat missing fields and `null` fields equivalently in most cases

---

## 5. Authentication

### 5.1 API Key Header (Recommended)

Primary authentication method mirrors the ElevenLabs pattern for developer familiarity:

```
xi-api-key: sawt_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

### 5.2 Bearer Token (OAuth / Dashboard Sessions)

For browser-based clients and OAuth flows:

```
Authorization: Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...
```

### 5.3 API Key Scopes

| Scope | Description |
|---|---|
| `tts:read` | Access TTS voice library and preview |
| `tts:write` | Create speech synthesis jobs |
| `stt:write` | Submit audio for transcription |
| `voices:read` | List and retrieve voices |
| `voices:write` | Create, clone, and manage voices |
| `agents:read` | Read agent configurations |
| `agents:write` | Create and manage agents |
| `billing:read` | Read usage and billing data |
| `webhooks:write` | Manage webhook endpoints |

### 5.4 Signed URLs (Temporary Access)

For widget embeds and client-side audio playback, time-limited signed URLs are used instead of exposing API keys:

```
GET /v1/voices/{voiceId}/preview?token=st_xxxx&expires=1741785600
```

Signed URL tokens are generated server-side and expire in 1 hour by default.

---

## 6. Pagination

All list endpoints use **cursor-based pagination**. Offset pagination is explicitly not supported due to its instability with real-time data and poor performance on large datasets.

### 6.1 Request Parameters

| Parameter | Type | Default | Max | Description |
|---|---|---|---|---|
| `limit` | integer | 20 | 100 | Number of items to return |
| `cursor` | string | — | — | Opaque cursor from previous response |

### 6.2 Response Structure

```json
GET /v1/voices?limit=2
HTTP/1.1 200 OK

{
  "data": [
    { "id": "voice_001", "name": "Layla", ... },
    { "id": "voice_002", "name": "Omar",  ... }
  ],
  "pagination": {
    "hasMore": true,
    "nextCursor": "cur_eyJpZCI6InZvaWNlXzAwMiJ9",
    "total": 48
  }
}
```

### 6.3 Cursor Behavior

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API

    C->>A: GET /v1/voices?limit=20
    A-->>C: { data: [...20 items], pagination: { hasMore: true, nextCursor: "cur_xxx" } }
    C->>A: GET /v1/voices?limit=20&cursor=cur_xxx
    A-->>C: { data: [...20 items], pagination: { hasMore: false, nextCursor: null } }
```

- Cursors are **opaque** — clients must not parse or construct them
- Cursors are **forward-only** — there is no previous cursor
- A cursor is valid for **24 hours** after it is issued
- An expired cursor returns a `400` error with code `cursor_expired`

---

## 7. Filtering & Sorting

### 7.1 Filtering

Filters are expressed as query parameters. Multiple filters are ANDed together.

```
GET /v1/voices?language=ar-SA&gender=female&style=conversational
GET /v1/speech-jobs?status=completed&createdAfter=2026-01-01T00:00:00Z
GET /v1/transcriptions?language=ar-EG&durationMin=30
```

### 7.2 Multi-Value Filters

When a filter accepts multiple values, repeat the parameter:

```
GET /v1/voices?language=ar-SA&language=ar-EG&language=ar-MA
```

### 7.3 Sorting

Sorting uses a `sort` query parameter with `field:direction` syntax:

```
GET /v1/voices?sort=createdAt:desc
GET /v1/speech-jobs?sort=createdAt:asc
GET /v1/voices?sort=name:asc
```

Default sort is `createdAt:desc` (newest first) unless the endpoint documents otherwise.

### 7.4 Searchable Fields

Text search uses the `q` parameter:

```
GET /v1/voices?q=layla
GET /v1/agents?q=customer+support
```

---

## 8. Error Response Format

All errors return a consistent JSON structure regardless of the error type or HTTP status code.

### 8.1 Error Envelope

```json
{
  "status": "error",
  "error": {
    "code": "rate_limit_exceeded",
    "message": "You have exceeded the rate limit for this endpoint. Please slow down.",
    "requestId": "req_01HZ4K9MXVW3P7QRCBN5T8GF2A",
    "details": { }
  }
}
```

| Field | Type | Description |
|---|---|---|
| `status` | string | Always `"error"` for error responses |
| `error.code` | string | Machine-readable snake_case error code |
| `error.message` | string | Human-readable description, safe to display |
| `error.requestId` | string | Unique request ID for support/debugging |
| `error.details` | object | Optional additional context (validation errors, etc.) |

### 8.2 Validation Error Details

Validation errors include a `details.fields` array:

```json
{
  "status": "error",
  "error": {
    "code": "validation_error",
    "message": "The request body contains invalid fields.",
    "requestId": "req_01HZ4K9MXVW3P7QRCBN5T8GF2A",
    "details": {
      "fields": [
        {
          "field": "voiceSettings.stability",
          "message": "Must be a number between 0 and 1",
          "received": 1.5
        },
        {
          "field": "language",
          "message": "Must be a valid BCP-47 language tag",
          "received": "arabic"
        }
      ]
    }
  }
}
```

---

## 9. Error Codes Catalog

### 9.1 Authentication Errors (401, 403)

| Code | HTTP | Description |
|---|---|---|
| `missing_api_key` | 401 | No API key provided in request |
| `invalid_api_key` | 401 | API key does not exist or has been revoked |
| `expired_api_key` | 401 | API key has passed its expiry date |
| `insufficient_scope` | 403 | API key lacks required scope for this action |
| `account_suspended` | 403 | Account has been suspended |
| `ip_not_allowed` | 403 | Request IP is not in the API key allowlist |
| `signed_url_expired` | 401 | The signed URL token has expired |
| `signed_url_invalid` | 401 | The signed URL token signature is invalid |

### 9.2 Validation Errors (400)

| Code | HTTP | Description |
|---|---|---|
| `validation_error` | 400 | One or more request fields failed validation |
| `missing_required_field` | 400 | A required field is absent from the request |
| `invalid_field_type` | 400 | A field value has the wrong data type |
| `invalid_enum_value` | 400 | A field value is not in the allowed set |
| `text_too_long` | 400 | Input text exceeds the maximum character limit |
| `unsupported_language` | 400 | Language code is not supported |
| `unsupported_format` | 400 | Requested audio output format is not supported |
| `cursor_expired` | 400 | Pagination cursor has expired (>24h) |
| `cursor_invalid` | 400 | Pagination cursor is malformed or tampered |

### 9.3 Not Found Errors (404)

| Code | HTTP | Description |
|---|---|---|
| `resource_not_found` | 404 | The requested resource does not exist |
| `voice_not_found` | 404 | Specified voice ID does not exist |
| `model_not_found` | 404 | Specified model ID does not exist |
| `project_not_found` | 404 | Specified project does not exist |
| `agent_not_found` | 404 | Specified agent does not exist |

### 9.4 Conflict Errors (409)

| Code | HTTP | Description |
|---|---|---|
| `duplicate_resource` | 409 | Resource with this identifier already exists |
| `idempotency_conflict` | 409 | Idempotency key reused with different request body |
| `voice_name_taken` | 409 | A voice with this name already exists in the project |

### 9.5 Rate Limit Errors (429)

| Code | HTTP | Description |
|---|---|---|
| `rate_limit_exceeded` | 429 | Too many requests in the current window |
| `concurrent_limit_exceeded` | 429 | Too many concurrent WebSocket connections |
| `character_limit_exceeded` | 429 | Monthly character quota exceeded |
| `character_limit_warning` | 200 | Quota above 80% — informational, not an error |

### 9.6 Billing Errors (402)

| Code | HTTP | Description |
|---|---|---|
| `payment_required` | 402 | No active subscription or credits exhausted |
| `feature_not_in_plan` | 402 | Requested feature requires a higher plan tier |
| `quota_exceeded` | 402 | Hard usage quota exceeded for current billing period |

### 9.7 Server Errors (500, 502, 503)

| Code | HTTP | Description |
|---|---|---|
| `internal_server_error` | 500 | Unexpected server error — retry with backoff |
| `model_unavailable` | 503 | AI model is temporarily unavailable |
| `upstream_error` | 502 | Upstream dependency (e.g., cloud TTS) failed |
| `service_unavailable` | 503 | Service is undergoing maintenance |

---

## 10. Rate Limit Headers

All API responses include rate limit headers to help clients manage their request cadence.

### 10.1 Standard Headers

| Header | Description |
|---|---|
| `X-RateLimit-Limit` | Maximum requests allowed in the current window |
| `X-RateLimit-Remaining` | Remaining requests in the current window |
| `X-RateLimit-Reset` | Unix timestamp when the current window resets |
| `X-RateLimit-Policy` | Describes the rate limit policy (e.g., `100;w=60`) |
| `Retry-After` | Seconds to wait before retrying (only on 429 responses) |

### 10.2 Example Headers

```http
HTTP/1.1 200 OK
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 87
X-RateLimit-Reset: 1741786800
X-RateLimit-Policy: 100;w=60
```

On a 429 response:

```http
HTTP/1.1 429 Too Many Requests
Content-Type: application/json
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1741786800
Retry-After: 23
```

### 10.3 Rate Limit Tiers

| Plan | TTS Requests/min | STT Requests/min | Concurrent WS |
|---|---|---|---|
| Free | 10 | 5 | 2 |
| Starter | 60 | 30 | 5 |
| Professional | 300 | 150 | 20 |
| Enterprise | Custom | Custom | Custom |

---

## 11. Idempotency

### 11.1 Purpose

Idempotency allows clients to safely **retry failed POST requests** without risk of creating duplicate resources. This is critical for speech synthesis jobs and voice creation where network failures can leave the client uncertain whether the server processed the request.

### 11.2 Usage

Include the `Idempotency-Key` header on any `POST` request:

```http
POST /v1/speech-jobs
Content-Type: application/json
xi-api-key: sawt_live_xxxx
Idempotency-Key: idem_01HZ4K9MXVW3P7QRCBN5T8GF2A

{
  "text": "مرحباً",
  "voiceId": "voice_ar_SA_001"
}
```

### 11.3 Behavior

```mermaid
flowchart TD
    A[POST Request with Idempotency-Key] --> B{Key seen before?}
    B -->|No| C[Process request normally]
    C --> D[Store result with key]
    D --> E[Return 201 Created response]
    B -->|Yes, same body| F[Return cached response]
    F --> G[200 OK with original result]
    B -->|Yes, different body| H[Return 409 idempotency_conflict]
```

- **New key**: Request is processed normally, result is cached for 24 hours
- **Duplicate key + same body**: Cached response is returned immediately (no reprocessing)
- **Duplicate key + different body**: Returns `409 idempotency_conflict` error
- **Key expiry**: After 24 hours, the key is released and can be reused

### 11.4 Key Format

Idempotency keys must be:
- 1–255 characters long
- URL-safe characters only (`A-Z`, `a-z`, `0-9`, `-`, `_`)
- Globally unique per API key (not just per request type)

Recommended format: `idem_` prefix + ULIDv4 or UUID v4.

---

## 12. Versioning Strategy

### 12.1 URI-Based Versioning

The API version is part of the URL path:

```
https://api.sautify.com/v1/voices
https://api.sautify.com/v2/voices   # future
```

This approach is explicit, easy to debug, and supported by all HTTP clients and proxies.

### 12.2 Supported Versions

| Version | Status | End-of-Life |
|---|---|---|
| `v1` | Current (stable) | Not scheduled |

### 12.3 Breaking Change Policy

A new version is released when a **breaking change** is unavoidable. The process:

1. New version (`v2`) is developed alongside `v1`
2. `v2` is released in **beta** (`/v2/`) with at least 60 days notice
3. After stabilization, `v1` enters **deprecated** status
4. Deprecated version is supported for a **minimum of 12 months**
5. Sunset notices are sent via email, dashboard banner, and `Deprecation` response header

### 12.4 Deprecation Headers

When an endpoint or version is deprecated, responses include:

```http
Deprecation: true
Sunset: Sat, 01 Jan 2028 00:00:00 GMT
Link: <https://docs.sautify.com/migration/v1-to-v2>; rel="successor-version"
```

---

## 13. Streaming Responses

### 13.1 Overview

Audio synthesis responses can be streamed to the client to reduce time-to-first-byte (TTFB). Instead of waiting for the entire audio file to be generated, clients receive audio chunks as they are produced.

### 13.2 HTTP Streaming

```http
GET /v1/speech-jobs/{jobId}/stream
Accept: audio/mpeg

HTTP/1.1 200 OK
Content-Type: audio/mpeg
Transfer-Encoding: chunked
X-Request-Id: req_01HZ4K9MXVW3P7QRCBN5T8GF2A
```

The response body is a stream of audio chunks. The connection closes when generation is complete.

### 13.3 Supported Streaming Formats

| Content-Type | Format | Notes |
|---|---|---|
| `audio/mpeg` | MP3 | Default, widely compatible |
| `audio/ogg; codecs=opus` | Opus/Ogg | Best quality-to-size ratio |
| `audio/wav` | PCM WAV | Uncompressed, largest size |
| `audio/aac` | AAC | Good for mobile/broadcast |
| `audio/webm; codecs=opus` | Opus/WebM | Preferred for web browsers |

### 13.4 Alignment Data (Interleaved)

When the `Accept` header includes a custom type or a query parameter `includeAlignment=true` is set, the server can return a multipart streaming response that interleaves audio chunks with word-timing alignment data:

```
Content-Type: multipart/x-mixed-replace; boundary=sautify_boundary

--sautify_boundary
Content-Type: application/json

{"type":"alignment","words":[{"word":"مرحباً","start":0.0,"end":0.45}]}
--sautify_boundary
Content-Type: audio/mpeg

<binary audio chunk>
--sautify_boundary--
```

---

## 14. Webhook Delivery Format

### 14.1 Overview

Webhooks deliver asynchronous event notifications to customer-configured HTTPS endpoints. Sautify uses the **CloudEvents 1.0** specification as the event envelope.

### 14.2 CloudEvents Envelope

```json
POST https://customer.example.com/webhooks/sautify
Content-Type: application/cloudevents+json; charset=UTF-8
Sautify-Signature: sha256=a1b2c3d4e5f6...
Sautify-Webhook-Id: wh_01HZ4K9MXVW3P7QRCBN5T8GF2A
Sautify-Timestamp: 1741786400

{
  "specversion": "1.0",
  "type": "com.sautify.speech-job.completed",
  "source": "https://api.sautify.com/v1/speech-jobs/job_abc123",
  "id": "evt_01HZ4K9MXVW3P7QRCBN5T8GF2A",
  "time": "2026-03-12T08:45:00Z",
  "datacontenttype": "application/json",
  "data": {
    "jobId": "job_abc123",
    "status": "completed",
    "audioUrl": "https://cdn.sautify.com/output/job_abc123.mp3",
    "durationSeconds": 4.2,
    "charactersUsed": 7
  }
}
```

### 14.3 HMAC-SHA256 Signature

Every webhook delivery is signed to allow receivers to verify authenticity:

```
Sautify-Signature: sha256=<hex_digest>
Sautify-Timestamp: <unix_timestamp>
```

**Verification algorithm:**

```
signed_payload = timestamp + "." + raw_request_body
expected_signature = HMAC-SHA256(webhook_secret, signed_payload)
provided_signature = header["Sautify-Signature"].split("=")[1]
valid = constant_time_compare(expected_signature, provided_signature)
```

Reject events where `|now - timestamp| > 300` seconds to prevent replay attacks.

### 14.4 Event Types

| Event Type | Description |
|---|---|
| `com.sautify.speech-job.completed` | Speech synthesis job completed |
| `com.sautify.speech-job.failed` | Speech synthesis job failed |
| `com.sautify.transcription.completed` | Transcription job completed |
| `com.sautify.voice.clone-completed` | Voice cloning completed |
| `com.sautify.agent.session-ended` | Agent conversation session ended |
| `com.sautify.billing.quota-warning` | Usage quota reached 80% |
| `com.sautify.billing.quota-exceeded` | Usage quota exceeded 100% |

### 14.5 Retry Policy

```mermaid
sequenceDiagram
    participant S as Sautify
    participant W as Webhook Endpoint

    S->>W: POST /webhooks (attempt 1)
    W-->>S: 500 Internal Server Error
    Note over S: Wait 30 seconds
    S->>W: POST /webhooks (attempt 2)
    W-->>S: 500 Internal Server Error
    Note over S: Wait 5 minutes
    S->>W: POST /webhooks (attempt 3)
    W-->>S: 200 OK
```

| Attempt | Delay Before Retry |
|---|---|
| 1 | Immediate |
| 2 | 30 seconds |
| 3 | 5 minutes |
| 4 | 30 minutes |
| 5 | 2 hours |

After 5 failed attempts, the event is marked as **failed** and no further retries are made. Failed events are accessible in the dashboard for up to 72 hours and can be manually re-delivered.

A webhook endpoint is considered **successful** if it returns any `2xx` HTTP status code within 30 seconds.

---

*End of API Design Guidelines*
