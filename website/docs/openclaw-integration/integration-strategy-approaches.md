---
sidebar_position: 1
title: "Integration Strategy & Approaches"
---

# OpenClaw Integration Strategy & Approaches

**Document ID:** STRAT-OC-001
**Version:** 1.0
**Status:** Draft
**Date:** 2026-03-15
**Author:** Architecture & Strategy Team

---

## 1. Document References

| Document | ID | Version | Description |
|----------|-----|---------|-------------|
| System Architecture HLD | HLD-SawtAI-001 | 1.2 | System-wide architecture |
| Security Architecture | SEC-001 | 1.0 | Threat model, encryption, auth |
| Conversational Agents LLD | LLD-AGENTS-001 | 1.0 | Agent runtime, RAG, tools |
| Go-to-Market Strategy | GTM-001 | 1.0 | Arabic-first GTM, developer adoption |
| OpenClaw Integration HLD | HLD-OC-001 | 1.0 | Architecture diagrams, data flows |
| OpenClaw Integration LLD | LLD-OC-001 | 1.0 | Implementation details |
| OpenClaw Security Threat Model | SEC-OC-001 | 1.0 | STRIDE analysis for OpenClaw |

---

## 2. Executive Summary

This document evaluates integration strategies for incorporating **OpenClaw** (https://openclaw.ai) — an open-source, self-hosted personal AI assistant framework — into the Sawt AI platform. OpenClaw provides a channel-agnostic messaging gateway, agent runtime, voice pipeline, and extensible skill system that aligns with Sawt AI's goal of becoming the definitive Arabic voice AI platform.

### Strategic Rationale

| Factor | Relevance to Sawt AI |
|--------|---------------------|
| **Distribution** | OpenClaw connects to 13+ messaging channels (WhatsApp, Telegram, Slack, Discord, iMessage). Each becomes a distribution channel for Sawt AI voices. |
| **Voice Pipeline** | OpenClaw's Talk Mode and Voice Call plugin already use ElevenLabs TTS. Replacing ElevenLabs with Sawt AI TTS is a config-level change. |
| **Developer Ecosystem** | ClawHub (skill marketplace) has a growing developer base. A Sawt AI skill places our API in front of every OpenClaw user. |
| **Agent Market** | Conversational AI agents are a core Sawt AI offering. OpenClaw provides a complementary local-first agent runtime that extends our reach. |
| **Arabic-First Gap** | No existing OpenClaw skill provides Arabic-optimized voice AI. First-mover advantage in this niche. |

---

## 3. Approach Evaluation Framework

### 3.1 Evaluation Criteria

| Criterion | Weight | Description |
|-----------|--------|-------------|
| **Integration Effort** | 20% | Engineering hours, complexity, dependencies |
| **Security Posture** | 25% | Attack surface, credential management, data flow risks |
| **Revenue Impact** | 20% | Direct monetization path, developer adoption, upsell potential |
| **Maintenance Burden** | 15% | Ongoing compatibility, version tracking, support cost |
| **Strategic Alignment** | 20% | Fit with Sawt AI roadmap, Arabic-first mission, platform vision |

### 3.2 Scoring Scale

| Score | Meaning |
|-------|---------|
| 5 | Excellent — clear advantage, minimal risk |
| 4 | Good — strong fit with minor trade-offs |
| 3 | Acceptable — workable but notable limitations |
| 2 | Weak — significant drawbacks |
| 1 | Poor — misaligned or high risk |

---

## 4. Integration Approaches

### 4.1 Approach A: TTS/STT Provider Replacement (Config-Only)

#### Description

Replace ElevenLabs/OpenAI as OpenClaw's TTS and STT provider by configuring `openclaw.json` to point at Sawt AI's OpenAI-compatible API endpoints. No code changes to OpenClaw.

#### How It Works

```mermaid
sequenceDiagram
    participant User
    participant Channel as Messaging Channel<br/>(WhatsApp/Telegram)
    participant GW as OpenClaw Gateway<br/>(localhost:18789)
    participant Agent as Agent Runtime
    participant SawtTTS as Sawt AI TTS API<br/>(OpenAI-compatible)
    participant SawtSTT as Sawt AI STT API<br/>(Whisper-compatible)

    User->>Channel: Voice message
    Channel->>GW: Audio attachment
    GW->>SawtSTT: POST /v1/audio/transcriptions
    SawtSTT-->>GW: Transcript text
    GW->>Agent: Text + context
    Agent-->>GW: Response text
    GW->>SawtTTS: POST /v1/audio/speech<br/>{model, voice, input}
    SawtTTS-->>GW: Audio bytes (mp3/opus)
    GW->>Channel: Audio reply
    Channel->>User: Voice response
```

#### Configuration

```json
{
  "messages": {
    "tts": {
      "provider": "openai",
      "baseUrl": "https://api.sawtai.com/v1",
      "apiKey": "${SAWT_API_KEY}",
      "voice": "sawt-arabic-default",
      "model": "sawt-tts-v2"
    }
  }
}
```

#### Evaluation

| Criterion | Score | Justification |
|-----------|-------|---------------|
| Integration Effort | 5 | Zero code changes. Config file edit only. |
| Security Posture | 4 | API key is the only credential. Standard HTTPS transport. Slight risk: key stored in plaintext config without encryption. |
| Revenue Impact | 3 | Every TTS/STT call is a billable Sawt AI API call. Limited visibility — users may not know they're using Sawt AI. |
| Maintenance Burden | 5 | No code to maintain. Works as long as Sawt AI API is OpenAI-compatible. |
| Strategic Alignment | 3 | Positions Sawt AI as infrastructure but no brand presence. |
| **Weighted Total** | **3.95** | |

#### Risks

| Risk | Severity | Mitigation |
|------|----------|------------|
| API key stored in plaintext `openclaw.json` | Medium | Document best practice: use env vars `${SAWT_API_KEY}` |
| OpenClaw changes OpenAI-compatible TTS interface | Low | Monitor OpenClaw releases; interface is stable and widely used |
| Latency for remote API calls (vs. local ElevenLabs) | Medium | Offer regional API endpoints; support local model serving |

---

### 4.2 Approach B: Custom Skill on ClawHub (Marketplace Distribution)

#### Description

Build and publish a **Sawt AI skill** on ClawHub (OpenClaw's skill marketplace) that exposes the full Sawt AI API surface through natural language. Users install the skill and can generate speech, clone voices, transcribe audio, and run dubbing pipelines — all through chat.

#### How It Works

```mermaid
sequenceDiagram
    participant User
    participant Channel as Telegram / WhatsApp
    participant GW as OpenClaw Gateway
    participant Agent as Agent Runtime
    participant Skill as Sawt AI Skill<br/>(SKILL.md + scripts)
    participant API as Sawt AI API

    User->>Channel: "Generate Arabic speech for this text in Khalid's voice"
    Channel->>GW: Message
    GW->>Agent: Context + skill instructions
    Agent->>Skill: Interprets intent → calls exec tool
    Skill->>API: POST /v1/tts/generate<br/>{text, voice_id, dialect: "gulf"}
    API-->>Skill: Audio URL
    Skill-->>Agent: MEDIA:https://api.sawtai.com/audio/abc.mp3
    Agent-->>GW: Response + media
    GW->>Channel: Audio file + text
    Channel->>User: Generated speech
```

#### Skill Structure

```
sawt-ai/
├── SKILL.md
├── scripts/
│   ├── tts-generate.sh
│   ├── stt-transcribe.sh
│   ├── voice-clone.sh
│   ├── voice-list.sh
│   └── dubbing-submit.sh
```

#### SKILL.md

```markdown
---
name: sawt-ai
description: Arabic-first Voice AI — TTS, STT, voice cloning, dubbing via Sawt AI
metadata: {
  "openclaw": {
    "requires": { "env": ["SAWT_API_KEY"] },
    "primaryEnv": "SAWT_API_KEY"
  },
  "emoji": "🎙️",
  "user-invocable": true
}
---

# Sawt AI — Arabic Voice AI Platform

You have access to Sawt AI, the leading Arabic-first voice AI platform.

## Available Operations

### Text-to-Speech
Generate natural Arabic speech in 30+ dialects.
Use: `exec {baseDir}/scripts/tts-generate.sh "<text>" "<voice_id>" "<dialect>"`
Dialects: gulf, levantine, egyptian, maghrebi, msa

### Speech-to-Text
Transcribe Arabic audio with dialect detection.
Use: `exec {baseDir}/scripts/stt-transcribe.sh "<audio_url>"`

### Voice Cloning
Clone a voice from audio samples (requires user consent confirmation).
Use: `exec {baseDir}/scripts/voice-clone.sh "<voice_name>" "<sample_url_1>" "<sample_url_2>"`
IMPORTANT: Always confirm user has consent rights before cloning.

### Voice Library
List available voices filtered by dialect.
Use: `exec {baseDir}/scripts/voice-list.sh "<dialect>"`

### Dubbing
Submit video/audio for Arabic dubbing pipeline.
Use: `exec {baseDir}/scripts/dubbing-submit.sh "<media_url>" "<target_dialect>" "<source_language>"`
```

#### Evaluation

| Criterion | Score | Justification |
|-----------|-------|---------------|
| Integration Effort | 4 | SKILL.md + shell scripts. No compiled code. Moderate effort for testing across channels. |
| Security Posture | 3 | API key injected via env var. Shell scripts execute curl — risk of command injection if inputs not sanitized. Voice cloning consent enforcement is advisory, not enforced. |
| Revenue Impact | 5 | Direct API consumption billing. Brand presence on ClawHub. Every install is a new customer lead. |
| Maintenance Burden | 3 | Must track Sawt AI API changes and OpenClaw skill format changes. |
| Strategic Alignment | 5 | Full brand presence. Arabic-first positioning. Developer ecosystem growth. |
| **Weighted Total** | **4.00** | |

#### Risks

| Risk | Severity | Mitigation |
|------|----------|------------|
| Shell injection via unsanitized user input in `exec` calls | High | Strict input validation in scripts; use parameterized API calls; escape all user inputs |
| Voice cloning consent bypass (user claims consent without verification) | Critical | Server-side consent verification in Sawt AI API; require signed consent token |
| ClawHub discoverability (skill gets buried among 50+ skills) | Medium | SEO-optimize skill description; Arabic keyword targeting; launch promotion |
| Skill format breaking changes in OpenClaw | Low | Pin to specific OpenClaw version; automated compatibility testing |

---

### 4.3 Approach C: OpenClaw Plugin (Deep Integration)

#### Description

Build an **OpenClaw plugin** that runs inside the Gateway process, providing native Sawt AI capabilities including real-time TTS streaming, voice activity detection, and Arabic dialect-aware routing. This is deeper than a skill — it extends the Gateway itself.

#### How It Works

```mermaid
flowchart TB
    subgraph "OpenClaw Gateway Process"
        ADAPTER[Channel Adapters<br/>WhatsApp, Telegram, etc.]
        ROUTER[Message Router]
        AGENT[Agent Runtime]

        subgraph "Sawt AI Plugin"
            TTS_PLUGIN[TTS Provider<br/>Sawt AI Streaming]
            STT_PLUGIN[STT Provider<br/>Sawt AI Arabic]
            DIALECT[Dialect Detector<br/>Auto-route by sender]
            VOICE_MGR[Voice Manager<br/>Per-user voice preferences]
        end

        ADAPTER --> ROUTER
        ROUTER --> AGENT
        AGENT --> TTS_PLUGIN
        AGENT --> STT_PLUGIN
        ADAPTER --> STT_PLUGIN
        DIALECT --> TTS_PLUGIN
        VOICE_MGR --> TTS_PLUGIN
    end

    TTS_PLUGIN --> SAWT_API[Sawt AI API]
    STT_PLUGIN --> SAWT_API
```

#### Plugin Manifest (`openclaw.plugin.json`)

```json
{
  "name": "@sawt-ai/openclaw-plugin",
  "version": "1.0.0",
  "description": "Native Sawt AI Arabic voice integration for OpenClaw",
  "openclaw": {
    "type": "plugin",
    "provides": ["tts-provider", "stt-provider"],
    "requires": {
      "env": ["SAWT_API_KEY", "SAWT_API_BASE_URL"]
    },
    "skills": ["./skills/sawt-ai"],
    "config": {
      "defaultDialect": "msa",
      "autoDetectDialect": true,
      "voiceFallback": "sawt-arabic-default",
      "streamingEnabled": true
    }
  }
}
```

#### Evaluation

| Criterion | Score | Justification |
|-----------|-------|---------------|
| Integration Effort | 2 | Requires TypeScript plugin development against OpenClaw's internal APIs. Must track Gateway internals. |
| Security Posture | 3 | Plugin runs inside Gateway process — shared memory space. Must handle credential isolation carefully. But enables enforcing consent verification at plugin level. |
| Revenue Impact | 5 | Deep integration = stickier adoption. Streaming TTS is premium feature. Dialect auto-detection is unique value. |
| Maintenance Burden | 2 | Tightly coupled to OpenClaw internals. Gateway API changes break the plugin. Requires dedicated maintainer. |
| Strategic Alignment | 4 | Strong technical differentiation but high coupling risk. |
| **Weighted Total** | **3.25** | |

#### Risks

| Risk | Severity | Mitigation |
|------|----------|------------|
| Plugin runs in Gateway process — memory/crash isolation | High | Thorough error handling; crash recovery; health checks |
| Tight coupling to OpenClaw internal APIs | High | Abstract behind interface layer; automated integration tests against OpenClaw CI |
| Gateway version upgrades may break plugin | Medium | Pin versions; maintain compatibility matrix |
| Shared process credential exposure | Medium | Scoped environment variables; credential rotation |

---

### 4.4 Approach D: OpenClaw Fork (Full Control)

#### Description

Fork the OpenClaw repository and create a **Sawt AI branded distribution** ("Sawt Agent") with native Arabic voice capabilities baked in. Ships as a standalone product.

#### How It Works

```mermaid
flowchart LR
    subgraph "Sawt Agent (OpenClaw Fork)"
        GW[Gateway<br/>Modified]
        AGENT[Agent Runtime<br/>Arabic-tuned]
        ARABIC[Arabic NLP<br/>Diacritization, G2P]
        VOICE[Sawt TTS/STT<br/>Native Integration]
        SKILLS[Sawt Skills<br/>Pre-bundled]
    end

    subgraph "Upstream OpenClaw"
        UPSTREAM[Main Branch]
    end

    UPSTREAM -->|Cherry-pick / Rebase| GW
    GW --> AGENT
    AGENT --> ARABIC
    AGENT --> VOICE
    AGENT --> SKILLS
```

#### Evaluation

| Criterion | Score | Justification |
|-----------|-------|---------------|
| Integration Effort | 1 | Full fork maintenance. Must rebase against upstream. Significant ongoing engineering investment. |
| Security Posture | 4 | Full control over security implementation. Can harden beyond upstream. |
| Revenue Impact | 4 | Branded product with full control. But fragments the ecosystem — not on ClawHub. |
| Maintenance Burden | 1 | Must continuously merge upstream changes. Fork divergence is a serious risk. |
| Strategic Alignment | 3 | Full brand control but isolates from OpenClaw community growth. |
| **Weighted Total** | **2.75** | |

#### Risks

| Risk | Severity | Mitigation |
|------|----------|------------|
| Fork divergence from upstream | Critical | Dedicated team for rebase cadence; minimize diff surface |
| Community isolation | High | Contribute back to upstream; maintain compatibility |
| Duplicated security patching | High | Automated upstream security monitoring; fast cherry-pick pipeline |
| Engineering resource drain | High | Only justified at scale (10K+ users of the forked product) |

---

### 4.5 Approach E: Webhook + Hook Event Pipeline (API Proxy)

#### Description

Use OpenClaw's **webhook ingress** (`POST /hooks/agent`) and **internal hooks** (event-driven TypeScript handlers) to build a bidirectional pipeline between Sawt AI's backend and OpenClaw. Sawt AI pushes events (transcription complete, voicemail received) into OpenClaw, and hooks route audio processing through Sawt AI APIs.

#### How It Works

```mermaid
sequenceDiagram
    participant SawtBackend as Sawt AI Backend
    participant Webhook as OpenClaw Webhook<br/>POST /hooks/agent
    participant GW as OpenClaw Gateway
    participant Hook as audio-processor Hook<br/>(handler.ts)
    participant Agent as Agent Runtime
    participant SawtAPI as Sawt AI API

    Note over SawtBackend,Webhook: Inbound: Sawt AI pushes events into OpenClaw
    SawtBackend->>Webhook: POST /hooks/agent<br/>{message: "New voicemail from +966...", agentId: "default"}
    Webhook->>GW: Authenticated event
    GW->>Agent: Isolated agent turn
    Agent-->>GW: "Summarized voicemail and notified user"

    Note over GW,SawtAPI: Outbound: Hooks route audio through Sawt AI
    GW->>Hook: message:received (audio attachment)
    Hook->>SawtAPI: POST /v1/audio/transcriptions<br/>{file, model: "sawt-stt-v2", language: "ar"}
    SawtAPI-->>Hook: {text, dialect: "gulf", confidence: 0.97}
    Hook-->>GW: Enriched context with transcript + dialect
```

#### Evaluation

| Criterion | Score | Justification |
|-----------|-------|---------------|
| Integration Effort | 3 | TypeScript hook development + webhook configuration. Moderate complexity. |
| Security Posture | 4 | Webhook requires Bearer token authentication. Hooks are scoped to specific events. Network boundary is clear. |
| Revenue Impact | 3 | Enables advanced workflows but not directly visible to end users. Best as complement to Approach B. |
| Maintenance Burden | 3 | Hooks are event-driven — less coupling than plugins. But must track hook event schema changes. |
| Strategic Alignment | 4 | Enables real-time audio pipeline integration that maps to Sawt AI's core capabilities. |
| **Weighted Total** | **3.45** | |

---

## 5. Comparison Matrix

| Criterion (Weight) | A: Config Replace (3.95) | B: ClawHub Skill (4.00) | C: Plugin (3.25) | D: Fork (2.75) | E: Webhook Pipeline (3.45) |
|---------------------|--------------------------|-------------------------|-------------------|-----------------|---------------------------|
| Integration Effort (20%) | 5 | 4 | 2 | 1 | 3 |
| Security Posture (25%) | 4 | 3 | 3 | 4 | 4 |
| Revenue Impact (20%) | 3 | 5 | 5 | 4 | 3 |
| Maintenance Burden (15%) | 5 | 3 | 2 | 1 | 3 |
| Strategic Alignment (20%) | 3 | 5 | 4 | 3 | 4 |
| **Weighted Score** | **3.95** | **4.00** | **3.25** | **2.75** | **3.45** |
| **Rank** | **2nd** | **1st** | **4th** | **5th** | **3rd** |

```mermaid
quadrantChart
    title Integration Approach Positioning
    x-axis Low Effort --> High Effort
    y-axis Low Impact --> High Impact
    quadrant-1 Sweet Spot
    quadrant-2 Strategic Bet
    quadrant-3 Quick Win
    quadrant-4 Avoid
    A - Config Replace: [0.15, 0.50]
    B - ClawHub Skill: [0.35, 0.85]
    C - Plugin: [0.65, 0.75]
    D - Fork: [0.90, 0.55]
    E - Webhook Pipeline: [0.45, 0.60]
```

---

## 6. Recommended Strategy: Phased Approach

### Phase 1: Foundation (Immediate)

**Approach A (Config Replace) + Approach B (ClawHub Skill)**

Execute both simultaneously. Approach A gives instant Sawt AI TTS/STT integration with zero code. Approach B builds brand presence and developer acquisition via ClawHub.

| Deliverable | Approach | Description |
|-------------|----------|-------------|
| `openclaw.json` configuration guide | A | Documentation for pointing OpenClaw TTS/STT at Sawt AI API |
| Sawt AI ClawHub Skill | B | Full-featured skill: TTS, STT, voice cloning, dubbing, voice library |
| OpenAI-compatible TTS endpoint | A | Ensure Sawt AI API implements `POST /v1/audio/speech` |
| OpenAI-compatible STT endpoint | A | Ensure Sawt AI API implements `POST /v1/audio/transcriptions` |

### Phase 2: Deep Integration

**Approach E (Webhook + Hook Pipeline)**

Once Phase 1 proves adoption, add the event-driven pipeline for advanced workflows.

| Deliverable | Approach | Description |
|-------------|----------|-------------|
| `audio-processor` hook | E | Auto-route inbound audio through Sawt AI STT with dialect detection |
| `voicemail-handler` hook | E | Transcribe + summarize voicemails via Sawt AI |
| Webhook integration guide | E | Documentation for pushing Sawt AI events into OpenClaw |
| Quality monitoring hook | E | Track TTS latency and quality metrics |

### Phase 3: Strategic Expansion (Conditional)

**Approach C (Plugin) — only if adoption justifies investment**

| Trigger Condition | Then |
|-------------------|------|
| 1,000+ ClawHub skill installs | Evaluate streaming TTS plugin for premium users |
| Enterprise demand for on-prem | Build plugin for air-gapped deployments |
| Competitive threat from ElevenLabs OpenClaw skill | Accelerate plugin for deeper integration moat |

### Anti-Pattern: Avoid Approach D (Fork)

Forking OpenClaw is **not recommended** unless Sawt AI decides to make "Sawt Agent" a standalone product. The maintenance burden and community isolation outweigh the control benefits at current scale.

---

## 7. Build vs. Buy Analysis

### What OpenClaw Provides (Buy / Integrate)

| Capability | Build Cost if DIY | OpenClaw Provides |
|------------|-------------------|-------------------|
| WhatsApp/Telegram/Slack integration | 3-6 months, 2-3 engineers | Bundled, production-tested |
| Agent runtime with tool execution | 4-8 months, 3-4 engineers | Bundled, streaming RPC |
| Persistent memory system | 2-3 months, 1-2 engineers | SQLite + vector hybrid search |
| Voice call plugin (Twilio/Telnyx) | 2-4 months, 1-2 engineers | Bundled, multi-provider |
| Skill marketplace ecosystem | 6-12 months, 2-3 engineers | ClawHub, community-driven |
| Browser automation | 2-3 months, 1 engineer | Bundled |
| Cron/webhook/hook automation | 1-2 months, 1 engineer | Bundled |

**Estimated DIY cost: 12-24 months, $500K-$1.2M**
**OpenClaw integration cost: 2-4 weeks, $15K-$30K**

### What Sawt AI Provides (Build / Own)

| Capability | Why We Own This |
|------------|-----------------|
| Arabic-first TTS models | Core differentiator, competitive moat |
| Arabic-first STT models | Core differentiator, dialect mastery |
| Voice cloning pipeline | IP-sensitive, consent enforcement |
| Dubbing pipeline | Complex multi-step orchestration, unique to Sawt AI |
| Multi-Agent Meeting Rooms | Flagship feature, no OpenClaw equivalent |
| Billing/metering | Revenue infrastructure, must own |
| Enterprise compliance (SOC 2, PDPL) | Regulatory requirement, cannot delegate |

### Boundary Principle

> **Sawt AI owns the models, the API, and the billing. OpenClaw owns the messaging channels, the agent runtime, and the local execution.**

This boundary ensures Sawt AI retains control over revenue-critical and security-sensitive components while leveraging OpenClaw for distribution and user-facing orchestration.

---

## 8. Competitive Positioning

### Current Landscape

| Competitor | OpenClaw Integration Status |
|------------|----------------------------|
| ElevenLabs | Default TTS provider in Talk Mode. Deep community adoption. |
| OpenAI TTS | Supported natively. Used in Voice Call plugin. |
| Deepgram | Community skill available. STT focus. |
| PlayHT | No official integration. |
| Resemble AI | No official integration. |
| **Sawt AI** | **Not yet present. Arabic voice AI gap is wide open.** |

### Sawt AI Competitive Advantage on OpenClaw

| Advantage | Detail |
|-----------|--------|
| **Arabic dialect coverage** | No existing OpenClaw integration supports Gulf, Levantine, Egyptian, Maghrebi dialects natively |
| **Combined TTS + STT + Cloning** | ElevenLabs integration is TTS-only. Sawt AI can offer full audio pipeline. |
| **Consent-verified voice cloning** | Security differentiator — no other skill enforces server-side consent verification |
| **MENA market positioning** | Arabic keyword targeting on ClawHub captures underserved developer segment |

---

## 9. Success Metrics

| Metric | Phase 1 Target | Phase 2 Target | Phase 3 Target |
|--------|---------------|---------------|---------------|
| ClawHub skill installs | 500 | 2,000 | 5,000 |
| Monthly API calls via OpenClaw | 10,000 | 100,000 | 500,000 |
| Revenue from OpenClaw channel | $1,000/mo | $10,000/mo | $50,000/mo |
| Developer signups attributed to OpenClaw | 100 | 500 | 2,000 |
| Average latency (TTS via OpenClaw) | < 500ms | < 300ms | < 200ms |
| Security incidents | 0 | 0 | 0 |

---

## 10. Risk Register

| Risk ID | Risk | Probability | Impact | Mitigation |
|---------|------|-------------|--------|------------|
| OC-R001 | OpenClaw project abandoned or acquired | Low | High | MIT license ensures fork rights. Skill format is simple/portable. |
| OC-R002 | ElevenLabs deepens OpenClaw integration, blocks competitors | Medium | High | Phase 1 establishes presence early. Plugin (Phase 3) creates deeper moat. |
| OC-R003 | Sawt AI API key leaked via plaintext config | Medium | Critical | Enforce env var usage in docs. Implement key scoping and rotation. See [Security Threat Model](openclaw-security-threat-model.md). |
| OC-R004 | Shell injection in skill scripts | Medium | Critical | Parameterized API calls. Input sanitization. Security review of all scripts. |
| OC-R005 | OpenClaw skill format breaking changes | Low | Medium | Automated compatibility tests. Pin to known-good versions. |
| OC-R006 | Latency degradation for remote TTS calls | Medium | Medium | Regional API endpoints. CDN for audio delivery. Local model serving option. |
| OC-R007 | Voice cloning misuse via OpenClaw skill | Medium | Critical | Server-side consent token verification. Rate limiting on cloning API. Audit logging. |

---

## 11. Decision

**Recommended approach: Phased strategy (A+B → E → C conditional)**

| Phase | Approach | Investment | Trigger |
|-------|----------|------------|---------|
| 1 | A (Config) + B (ClawHub Skill) | 2-4 weeks | Immediate |
| 2 | E (Webhook + Hook Pipeline) | 3-6 weeks | Phase 1 adoption confirmed |
| 3 | C (Plugin) | 8-12 weeks | 1,000+ skill installs or enterprise demand |
| Never | D (Fork) | N/A | Only if standalone "Sawt Agent" product is approved |

### Decision Rationale

1. **Lowest risk, highest ROI start**: Config replace (A) is zero-code. ClawHub skill (B) is low-code with direct revenue impact.
2. **Security-first escalation**: Each phase adds attack surface incrementally, allowing security review at each stage.
3. **Data-driven expansion**: Phase 3 (Plugin) is gated on adoption metrics, not assumptions.
4. **Avoids premature commitment**: Fork (D) is explicitly deferred to prevent engineering drain.

---

## 12. Key Assumptions

| ID | Assumption | Impact if Wrong | Validation Method |
|----|-----------|-----------------|-------------------|
| A1 | OpenClaw's OpenAI-compatible TTS interface (`POST /v1/audio/speech`) remains stable | Phase 1 config integration breaks | Monitor OpenClaw release notes; automated compatibility tests |
| A2 | OpenClaw project remains actively maintained (MIT license, community-driven) | Long-term viability risk | Track GitHub commit activity, community engagement, funding status |
| A3 | ClawHub skill marketplace reaches meaningful scale (1K+ active users) | Distribution channel value is limited | Monitor ClawHub install metrics; diversify channels if growth stalls |
| A4 | Sawt AI API can achieve < 500ms P95 latency for TTS from MENA region | User experience degradation for voice calls | Deploy regional API endpoints; benchmark before launch |
| A5 | OpenClaw users are willing to use a paid TTS/STT provider (vs. free Edge TTS) | Low conversion from install to paid usage | Free tier offering; quality comparison demos; developer onboarding |
| A6 | Shell-based skill scripts (`exec` tool) remain the primary skill execution model | Skill implementation needs rewrite if OpenClaw moves to a different tool model | Track OpenClaw roadmap; abstract API calls behind thin wrapper |
| A7 | Voice cloning consent can be meaningfully enforced through a combination of agent prompt + server-side token | Consent bypass leads to misuse and legal liability | Regular penetration testing of consent flow; legal review |
| A8 | OpenClaw's single-process Gateway architecture handles the load from Sawt AI skill usage without degradation | Performance issues for power users | Load testing; recommend resource minimums in documentation |

---

## 13. Licensing & IP Considerations

| Aspect | Detail |
|--------|--------|
| **OpenClaw License** | MIT — permissive, no copyleft obligations. We can build proprietary skills and plugins without licensing conflict. |
| **Skill License** | Sawt AI skill published on ClawHub should use MIT license (aligns with ecosystem norms). Shell scripts are thin wrappers; no proprietary IP in the skill itself. |
| **API IP** | All proprietary value (models, inference, dialect detection) stays server-side in Sawt AI cloud. Skill scripts contain no model weights, training data, or proprietary algorithms. |
| **Plugin License (Phase 3)** | If built, the OpenClaw plugin can be MIT (thin integration layer) or proprietary (if it contains dialect detection logic). Recommend MIT for ecosystem adoption. |
| **ClawHub Terms** | Review ClawHub's submission terms before publishing. Ensure no exclusivity clauses or revenue sharing requirements. |
| **Patent Risk** | OpenClaw's MIT license does not grant patent rights. Low risk — OpenClaw is an application framework, not a patented technology. |
| **Contributor License** | If contributing upstream to OpenClaw (bug fixes, features), review their CLA (Contributor License Agreement) requirements. |
