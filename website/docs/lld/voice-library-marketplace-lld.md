---
sidebar_position: 9
title: "Voice Library Marketplace"
---

# Voice Library & Marketplace — Low-Level Design

**Document:** `docs/04-lld/voice-library-marketplace-lld.md`
**Service:** Voice Library & Marketplace
**Last Updated:** 2026-03-12
**Status:** Draft
**References:** LLD-TTS-001 (TTS Service), LLD-VCS-001 (Voice Cloning Service), billing-and-metering-lld.md, data-architecture.md

---

## Table of Contents

1. [Overview](#overview)
2. [Service Architecture](#service-architecture)
3. [Voice Discovery](#voice-discovery)
4. [Voice Sharing Flow](#voice-sharing-flow)
5. [Moderation Pipeline](#moderation-pipeline)
6. [Creator Rewards Engine](#creator-rewards-engine)
7. [Voice Preview Service](#voice-preview-service)
8. [Collections](#collections)
9. [Data Model](#data-model)
10. [Search Implementation (OpenSearch)](#search-implementation-opensearch)
11. [API Endpoints](#api-endpoints)
12. [Credit Metering for Shared Voices](#credit-metering-for-shared-voices)

---

## 1. Overview

The Voice Library & Marketplace is a platform feature within Sawt AI that allows creators to publish their **Professional Voice Clones** for discovery and use by other workspace users. It combines:

- **Browse & Search** — OpenSearch-powered discovery with Arabic-first full-text search, dialect/language/accent filters, and curated collections.
- **Sharing & Governance** — Creator-controlled publishing with configurable notice periods, terms acceptance, and a multi-stage moderation pipeline.
- **Rewards Engine** — Usage-based compensation; every credit consumed by a consumer on a shared voice triggers a reward accrual for the creator.
- **Preview Service** — On-demand TTS preview generation with CDN caching, using standard phrases per language/dialect.
- **Metering Integration** — Consumer credit deduction + creator reward are two sides of a single atomic metering event (cross-reference: `billing-and-metering-lld.md §4`).

### Design Constraints

| Constraint | Decision |
|---|---|
| Only Professional Clones are sharable | Instant clones lack quality/consent guarantees required for marketplace |
| Voice sharing is opt-in | Creators explicitly enable sharing; disabled by default |
| Moderation required before public listing | All submitted voices pass automated + human review |
| Arabic-first search | OpenSearch custom Arabic analyzer with dialect-aware tokenisation |
| Reward payouts via Stripe Connect | Creator onboards with Stripe Connect before receiving payouts |

---

## 2. Service Architecture

### 2.1 Component Diagram

```mermaid
graph TB
    subgraph "Client Layer"
        WEB[Web Dashboard]
        SDK[REST / SDK]
    end

    subgraph "API Gateway (Kong)"
        GW[Kong Gateway\nAuth · Rate Limit · Quota]
    end

    subgraph "Voice Library Service (EKS — FastAPI)"
        BAPI[Browse & Search API]
        SAPI[Share Management API]
        MAPI[Moderation Admin API]
        CAPI[Collections API]
        RAPI[Rewards API]
        PAPI[Preview API]
    end

    subgraph "Search Engine"
        OS[OpenSearch Cluster\narabic_analyzer]
        OIDX[(voice_library index)]
    end

    subgraph "Moderation Pipeline"
        AUTOMOD[Auto-Mod Worker\nPython Lambda]
        CPDET[Copyright Detector\nAudio Fingerprint]
        QS[Quality Scorer]
        HRQ[Human Review Queue\nInternal Tool]
        APPEAL[Appeal Handler]
    end

    subgraph "Rewards Engine"
        RE[Rewards Calculator]
        RL[(rewards_ledger\nPostgreSQL)]
        PAYOUT[Payout Worker\nTemporal]
        STRIPE[Stripe Connect]
    end

    subgraph "Preview Service"
        PREV[Preview Generator]
        PREVCACHE[(Preview Cache\nRedis TTL=7d)]
        CDN[CloudFront CDN]
        TTS_SVC[TTS Service\nLLD-TTS-001]
    end

    subgraph "Persistent Storage"
        PG[(PostgreSQL Aurora\nVoice Library DB)]
        S3[(S3\nvoice-library-previews)]
        DDB[(DynamoDB\nmetering_events)]
    end

    subgraph "Event Bus"
        KAFKA[Kafka / EventBridge]
    end

    WEB --> GW
    SDK --> GW
    GW --> BAPI & SAPI & MAPI & CAPI & RAPI & PAPI

    BAPI --> OS
    BAPI --> PG

    SAPI --> PG
    SAPI --> KAFKA

    KAFKA --> AUTOMOD
    AUTOMOD --> CPDET & QS
    AUTOMOD --> HRQ
    HRQ --> MAPI

    MAPI --> PG
    MAPI --> OS

    PAPI --> PREVCACHE
    PAPI --> TTS_SVC
    PAPI --> S3
    S3 --> CDN

    KAFKA --> RE
    RE --> RL
    RL --> PAYOUT
    PAYOUT --> STRIPE

    DDB --> RE
```

### 2.2 Service Responsibilities

| Component | Responsibility |
|---|---|
| **Browse & Search API** | Paginated voice listings, faceted search, curated collections |
| **Share Management API** | Enable/disable sharing, set notice period, accept terms |
| **Moderation Admin API** | Internal tool endpoints: approve, reject, escalate, handle appeals |
| **Collections API** | CRUD for user and staff collections |
| **Rewards API** | Creator dashboard: balance, history, payout requests |
| **Preview API** | Generate/serve standard preview clips per voice |
| **Auto-Mod Worker** | Lambda invoked on `voice.share.submitted` event; runs copyright + quality checks |
| **Rewards Calculator** | Consumes `tts.synthesize.completed` events; applies reward formula for shared voices |
| **Payout Worker** | Temporal workflow: aggregates monthly rewards → Stripe Connect payout |

---

## 3. Voice Discovery

### 3.1 Browse Modes

#### Curated Collections
Staff-maintained collections surfaced on the Library homepage:
- **Staff Picks** — Monthly editorial selection, max 20 voices
- **New This Week** — Voices approved in the last 7 days, sorted by `published_at DESC`
- **Top Rated** — Voices with ≥ 20 ratings sorted by `bayesian_rating DESC`
- **Most Used** — Sorted by `total_uses_30d DESC`, refreshed every 6 hours
- **Arabic Dialects** — Sub-collections per dialect: Gulf, Levantine, Egyptian, Maghrebi, MSA
- **Category Collections** — Narration, Conversational, News Broadcast, Children's, SSML Expressive

#### Category Browse
Voices indexed by `category` field. Supported categories:

| Category | Arabic Label | Use Case |
|---|---|---|
| `narration` | سرد | Audiobooks, explainers |
| `conversational` | محادثة | Chatbots, assistants |
| `news` | أخبار | News broadcast, documentary |
| `children` | أطفال | Kids content, education |
| `expressive` | تعبيري | Marketing, entertainment |
| `professional` | مهني | Corporate, IVR |

### 3.2 Search Filters Schema

```
GET /v1/library/voices?
  q=<full-text-query>           # Arabic / English, analyzed
  &language[]=ar&language[]=en  # ISO 639-1
  &dialect[]=gulf&dialect[]=egyptian
  &accent[]=native&accent[]=foreign
  &gender[]=male&gender[]=female&gender[]=neutral
  &age_range[]=adult&age_range[]=youth&age_range[]=elder
  &category[]=narration
  &quality_min=0.7              # 0.0–1.0 quality score
  &sort=popularity|rating|newest|name
  &page=1&per_page=20
```

### 3.3 Sort Algorithms

| Sort Key | Formula / Field |
|---|---|
| `popularity` | `total_uses_30d * 0.6 + total_uses_alltime * 0.1 + rating_count * 0.3` — pre-computed every 6h |
| `rating` | Bayesian average: `(C × m + Σr) / (C + n)` where `C=20` prior, `m=3.5` baseline |
| `newest` | `published_at DESC` |
| `name` | `display_name ASC` with Arabic-aware Unicode collation |

---

## 4. Voice Sharing Flow

### 4.1 Sequence Diagram

```mermaid
sequenceDiagram
    actor Creator
    participant LibSvc as Voice Library Service
    participant VCSvc as Voice Cloning Service (LLD-VCS-001)
    participant Kafka as Event Bus (Kafka)
    participant AutoMod as Auto-Mod Worker
    participant CopDet as Copyright Detector
    participant QualSvc as Quality Scorer
    participant HRQ as Human Review Queue
    participant Mod as Moderator (Internal)
    participant OS as OpenSearch

    Creator->>LibSvc: PATCH /v1/voices/{id}/sharing\n{ sharing_enabled: true, notice_period_days: 7 }
    LibSvc->>VCSvc: GET /internal/voices/{id}\n(verify Professional Clone, consent=true)
    VCSvc-->>LibSvc: voice_type=professional, consent_verified=true

    LibSvc->>Creator: 200 — terms_acceptance_required: true\n(returns terms_version, requires re-call with accepted_terms_version)

    Creator->>LibSvc: PATCH /v1/voices/{id}/sharing\n{ accepted_terms_version: "v2.1" }
    LibSvc->>LibSvc: persist voice_sharing_settings\nstatus=PENDING_REVIEW

    LibSvc->>Kafka: emit voice.share.submitted\n{ voice_id, workspace_id, creator_id }

    Kafka->>AutoMod: consume voice.share.submitted
    AutoMod->>CopDet: fingerprint audio samples
    CopDet-->>AutoMod: { copyright_hit: false, confidence: 0.02 }
    AutoMod->>QualSvc: score audio quality
    QualSvc-->>AutoMod: { quality_score: 0.84, snr_db: 38.2 }

    alt Auto-approve (quality≥0.75 AND no copyright hit)
        AutoMod->>Kafka: emit voice.share.auto_approved
        Kafka->>LibSvc: consume → status=PENDING_HUMAN_REVIEW
        LibSvc->>HRQ: enqueue for human spot-check
    else Auto-reject
        AutoMod->>Kafka: emit voice.share.auto_rejected\n{ reason: "low_quality"|"copyright_hit" }
        Kafka->>LibSvc: consume → status=REJECTED
        LibSvc->>Creator: notify (email + in-app)
    end

    Mod->>HRQ: review voice in internal tool
    Mod->>LibSvc: POST /internal/moderation/approve { voice_id }

    LibSvc->>LibSvc: status=PUBLISHED, published_at=now()
    LibSvc->>OS: index voice document
    LibSvc->>Creator: notify — voice is live in library
```

### 4.2 Sharing States

```
DRAFT → PENDING_REVIEW → PENDING_HUMAN_REVIEW → PUBLISHED
                      ↘ REJECTED (auto)
                                              ↘ REJECTED (human)
                                              ↘ SUSPENDED (post-publish violation)
PUBLISHED → UNPUBLISHED (creator disables; notice_period observed)
```

### 4.3 Notice Period

When a creator disables sharing, consumers who have integrated the voice via API continue to work for `notice_period_days` (1–30, default 7). After expiry:
- Voice status transitions to `UNPUBLISHED`
- OpenSearch document is deleted
- TTS requests referencing the voice receive `HTTP 404 voice_not_in_library`
- Creator and active consumers are notified at T-7d, T-3d, T-0

---

## 5. Moderation Pipeline

### 5.1 Pipeline Overview

```mermaid
flowchart TD
    A([voice.share.submitted]) --> B[Auto-Mod Worker]

    B --> C{Copyright\nDetector}
    C -->|hit ≥ 0.8| REJ1[Reject: copyright_violation]
    C -->|clear| D{Quality\nScorer}

    D -->|score < 0.60| REJ2[Reject: quality_below_threshold]
    D -->|score 0.60–0.74| HRQ1[Human Review: quality_marginal]
    D -->|score ≥ 0.75| E{Metadata\nValidator}

    E -->|offensive tags / name| REJ3[Reject: inappropriate_metadata]
    E -->|pass| HRQ2[Human Review: spot-check]

    HRQ1 --> MOD{Moderator Decision}
    HRQ2 --> MOD

    MOD -->|approve| PUB([PUBLISHED])
    MOD -->|reject| REJ4([REJECTED — human])
    MOD -->|escalate| ESC[Senior Review]
    ESC --> MOD2{Sr. Decision}
    MOD2 -->|approve| PUB
    MOD2 -->|reject| REJ4

    REJ1 & REJ2 & REJ3 & REJ4 --> APPEAL{Creator\nAppeals?}
    APPEAL -->|yes, within 14d| REREVIEW[Re-enter Human Queue\nwith appeal_notes]
    APPEAL -->|no / expired| FINAL([Terminal: REJECTED])
    REREVIEW --> MOD
```

### 5.2 Copyright Detection

- **Method**: Audio fingerprinting using Chromaprint (AcoustID-compatible) against a reference database of copyrighted voice samples.
- **Confidence threshold**: ≥ 0.80 → auto-reject; 0.50–0.79 → flag for human review.
- **Scope**: Checks each uploaded training sample (`voice_samples` in S3), not the synthesised output.
- **Implementation**: Lambda function reads sample S3 URIs from the event; calls internal fingerprint service; result written to `moderation_checks` table.

### 5.3 Quality Scoring

Metrics computed by the Quality Scorer (cross-reference: LLD-VCS-001 §Audio Validation Pipeline):

| Metric | Weight | Threshold |
|---|---|---|
| SNR (signal-to-noise ratio, dB) | 30% | ≥ 35 dB for full score |
| MOS-LQO (Mean Opinion Score estimate) | 40% | ≥ 3.5 / 5.0 |
| Clipping / saturation ratio | 15% | < 0.5% of frames |
| Silence ratio | 15% | < 20% of total duration |

`quality_score = Σ(metric_score × weight)`, normalised to [0.0, 1.0].

### 5.4 Human Review SLA

| Priority | Trigger | SLA |
|---|---|---|
| Standard | Auto-passed quality ≥ 0.75 | 48 hours |
| Elevated | Marginal quality 0.60–0.74 | 24 hours |
| Urgent | Appeal submitted | 72 hours |

### 5.5 Post-Publish Enforcement

Automated re-scan triggered on:
- Community reports (`POST /v1/library/voices/\{id\}/report`)
- Periodic re-fingerprint scan (weekly, via scheduled Lambda)
- Manual moderator trigger

If a post-publish violation is found → voice transitions to `SUSPENDED` immediately; creator notified; 14-day appeal window opened.

---

## 6. Creator Rewards Engine

### 6.1 Reward Model

The reward model is **usage-based**: the creator earns a percentage of the credits consumed by each consumer when using the creator's shared voice for TTS synthesis.

```
creator_reward_credits = consumer_credits_charged × reward_rate
```

**Reward Rate Tiers** (based on creator's subscription plan):

| Creator Plan | Reward Rate | Notes |
|---|---|---|
| Starter | 15% | Paid to reward balance; payout min $25 |
| Professional | 25% | Lower payout threshold $10 |
| Business | 30% | Priority listing in search |
| Enterprise | 35% | Custom negotiated; dedicated support |

### 6.2 Reward Calculation Flow

```mermaid
flowchart LR
    A([tts.synthesize.completed event]) --> B{voice_source\n= library?}
    B -->|no| SKIP([skip])
    B -->|yes| C[Load voice_sharing_settings\nfor library_voice_id]
    C --> D[Lookup creator plan\n→ reward_rate]
    D --> E[credits_charged\n× reward_rate\n= reward_amount]
    E --> F[INSERT rewards_ledger\ntype=EARNED]
    F --> G[UPDATE creator\npending_balance\nin Redis]
    G --> H[Emit rewards.earned\nevent to Kafka]
```

**Event payload** (`tts.synthesize.completed`):
```json
{
  "job_id": "01JNXX...",
  "consumer_workspace_id": "ws_abc",
  "voice_id": "voice_lib_xyz",
  "library_voice_id": "voice_lib_xyz",
  "characters_synthesized": 1500,
  "credits_charged": 1500,
  "quality_tier": "standard",
  "timestamp": "2026-03-12T09:00:00Z"
}
```

### 6.3 Payout Workflow (Temporal)

```
RewardPayoutWorkflow (monthly, 1st of month):
  1. Query rewards_ledger WHERE creator_id=X AND status=PENDING AND period=prev_month
  2. SUM(reward_amount) → gross_payout
  3. Apply platform_fee (10% of gross_payout)
  4. net_payout = gross_payout - platform_fee
  5. IF net_payout >= payout_minimum_usd (plan-dependent):
       a. Convert reward credits → USD at current rate (credits_to_usd_rate from config)
       b. Stripe Connect: POST /v1/transfers { amount, destination: creator_stripe_account }
       c. UPDATE rewards_ledger SET status=PAID, payout_id=stripe_transfer_id
       d. INSERT payout_history record
       e. Notify creator (email + in-app)
  6. ELSE: carry forward to next month
```

**Credit → USD conversion**: `1,000 credits = $1.00` (configurable via admin config, consistent with billing-and-metering-lld.md §5).

### 6.4 Reward Ledger Schema

```sql
CREATE TABLE rewards_ledger (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id      UUID NOT NULL REFERENCES users(id),
    voice_id        UUID NOT NULL REFERENCES voices(id),
    consumer_job_id UUID NOT NULL,                -- tts job_id (idempotency key)
    period_month    DATE NOT NULL,                -- first day of billing month
    credits_earned  NUMERIC(12,4) NOT NULL,
    reward_rate     NUMERIC(5,4) NOT NULL,
    status          TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | PAID | REVERSED
    payout_id       TEXT,                         -- Stripe transfer_id
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(consumer_job_id)                       -- idempotency
);

CREATE INDEX idx_rewards_creator_period ON rewards_ledger(creator_id, period_month);
CREATE INDEX idx_rewards_status ON rewards_ledger(status) WHERE status = 'PENDING';
```

---

## 7. Voice Preview Service

### 7.1 Standard Preview Phrases

A curated set of phrases is maintained per language/dialect for generating consistent, comparable previews:

| Language | Dialect | Phrase (Arabic) | Transliteration |
|---|---|---|---|
| Arabic | MSA | "أهلاً وسهلاً بكم في صوت، منصة الذكاء الاصطناعي للصوت العربي" | MSA welcome phrase |
| Arabic | Gulf | "يا هلا وغلا، تفضلوا معنا في رحلة صوتية مميزة" | Gulf dialect greeting |
| Arabic | Egyptian | "أهلاً بيكم، ده صوت عربي أصيل مع تقنية الذكاء الاصطناعي" | Egyptian colloquial |
| Arabic | Levantine | "أهلين، هون منبدأ رحلتنا مع الصوت العربي الذكي" | Levantine greeting |
| Arabic | Maghrebi | "مرحبا بيكم، هادي هي تجربة الصوت الذكي بالعربية" | Maghrebi greeting |
| English | Neutral | "Welcome to Sawt AI — where Arabic voice meets artificial intelligence." | — |

### 7.2 Preview Generation Flow

```mermaid
sequenceDiagram
    participant Client
    participant PrevAPI as Preview API
    participant Redis as Preview Cache (Redis)
    participant S3 as S3 (previews bucket)
    participant CDN as CloudFront CDN
    participant TTS as TTS Service (LLD-TTS-001)

    Client->>PrevAPI: GET /v1/library/voices/{id}/preview\n?dialect=gulf&format=mp3

    PrevAPI->>Redis: GET preview:{voice_id}:{dialect}:{format}
    alt Cache HIT (TTL=7d)
        Redis-->>PrevAPI: cdn_url
        PrevAPI-->>Client: 302 Redirect → CDN URL
    else Cache MISS
        PrevAPI->>S3: HEAD s3://voice-library-previews/{voice_id}/{dialect}.mp3
        alt S3 object exists
            PrevAPI->>Redis: SET preview key → cdn_url (TTL=7d)
            PrevAPI-->>Client: 302 Redirect → CDN URL
        else Not in S3 — generate
            PrevAPI->>TTS: POST /v1/tts/synthesize\n{ voice_id, text: standard_phrase[dialect], format: mp3 }\n(internal; billed to system account)
            TTS-->>PrevAPI: audio stream
            PrevAPI->>S3: PUT s3://voice-library-previews/{voice_id}/{dialect}.mp3
            PrevAPI->>Redis: SET preview key → cdn_url (TTL=7d)
            PrevAPI-->>Client: 302 Redirect → CDN URL
        end
    end
```

### 7.3 Preview Invalidation

Preview cache is invalidated when:
- Voice sharing settings are updated (e.g., after re-training)
- Voice is updated in Voice Cloning Service (webhook: `voice.updated`)
- Moderator manually triggers regeneration via admin API

Invalidation: `DEL preview:\{voice_id\}:*` (Redis SCAN + DEL pattern) + S3 object lifecycle delete + CloudFront invalidation (`/previews/\{voice_id\}/*`).

### 7.4 Preview Cost Accounting

Preview generation calls the TTS service using a **system service account** (`workspace_id = SYSTEM_LIBRARY`). Credits consumed are charged to an internal platform cost centre — not to the creator or consumer. This is tracked in a `platform_preview_costs` DynamoDB table for internal accounting.

---

## 8. Collections

### 8.1 Collection Types

| Type | Created By | Visibility | Max Voices | Max per User |
|---|---|---|---|---|
| `staff_pick` | Sawt AI staff only | Public | 50 | N/A |
| `user` | Any authenticated user | Public or Private | 100 | 20 collections |
| `dialect` | Auto-generated | Public | Unlimited | N/A |
| `category` | Auto-generated | Public | Unlimited | N/A |

### 8.2 Collection CRUD

```
POST   /v1/library/collections               → create user collection
GET    /v1/library/collections               → list public collections (paginated)
GET    /v1/library/collections/{id}          → get collection with voices
PATCH  /v1/library/collections/{id}          → update name/description/visibility
DELETE /v1/library/collections/{id}          → soft-delete (creator only)

POST   /v1/library/collections/{id}/voices   → add voice to collection
DELETE /v1/library/collections/{id}/voices/{voice_id} → remove voice
```

### 8.3 Collection Schema

```sql
CREATE TABLE collections (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id    UUID REFERENCES workspaces(id),      -- NULL for system collections
    name            TEXT NOT NULL,
    name_ar         TEXT,                                  -- Arabic localised name
    description     TEXT,
    description_ar  TEXT,
    collection_type TEXT NOT NULL DEFAULT 'user',         -- staff_pick|user|dialect|category
    visibility      TEXT NOT NULL DEFAULT 'private',      -- public|private
    cover_image_url TEXT,
    is_deleted      BOOLEAN DEFAULT FALSE,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE collection_voices (
    collection_id   UUID REFERENCES collections(id) ON DELETE CASCADE,
    voice_id        UUID REFERENCES voices(id) ON DELETE CASCADE,
    position        INT DEFAULT 0,
    added_at        TIMESTAMPTZ DEFAULT NOW(),
    added_by        UUID REFERENCES users(id),
    PRIMARY KEY (collection_id, voice_id)
);

CREATE INDEX idx_collection_voices_voice ON collection_voices(voice_id);
```

---

## 9. Data Model

### 9.1 Core Tables

```sql
-- ─────────────────────────────────────────────
-- Voice Sharing Settings
-- ─────────────────────────────────────────────
CREATE TABLE voice_sharing_settings (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voice_id              UUID NOT NULL UNIQUE REFERENCES voices(id),
    creator_id            UUID NOT NULL REFERENCES users(id),
    workspace_id          UUID NOT NULL REFERENCES workspaces(id),
    sharing_enabled       BOOLEAN NOT NULL DEFAULT FALSE,
    status                TEXT NOT NULL DEFAULT 'DRAFT',
    -- DRAFT | PENDING_REVIEW | PENDING_HUMAN_REVIEW | PUBLISHED | REJECTED | SUSPENDED | UNPUBLISHED
    display_name          TEXT,
    display_name_ar       TEXT,
    description           TEXT,
    description_ar        TEXT,
    tags                  TEXT[],
    category              TEXT,                  -- narration|conversational|news|children|expressive|professional
    language              TEXT NOT NULL,          -- ISO 639-1: ar, en
    dialect               TEXT,                  -- gulf|egyptian|levantine|maghrebi|msa
    accent                TEXT,                  -- native|foreign|neutral
    gender                TEXT,                  -- male|female|neutral
    age_range             TEXT,                  -- youth|adult|elder
    quality_score         NUMERIC(4,3),          -- 0.000–1.000 (from auto-mod)
    notice_period_days    INT NOT NULL DEFAULT 7,
    accepted_terms_version TEXT,
    terms_accepted_at     TIMESTAMPTZ,
    published_at          TIMESTAMPTZ,
    unpublished_at        TIMESTAMPTZ,
    total_uses_alltime    BIGINT NOT NULL DEFAULT 0,
    total_uses_30d        INT NOT NULL DEFAULT 0,  -- refreshed by daily job
    popularity_score      NUMERIC(10,4) DEFAULT 0, -- pre-computed composite
    bayesian_rating       NUMERIC(4,3) DEFAULT 0,
    rating_count          INT NOT NULL DEFAULT 0,
    created_at            TIMESTAMPTZ DEFAULT NOW(),
    updated_at            TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_vss_status ON voice_sharing_settings(status);
CREATE INDEX idx_vss_creator ON voice_sharing_settings(creator_id);
CREATE INDEX idx_vss_published ON voice_sharing_settings(status, published_at DESC)
    WHERE status = 'PUBLISHED';

-- ─────────────────────────────────────────────
-- Voice Ratings
-- ─────────────────────────────────────────────
CREATE TABLE voice_ratings (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voice_id        UUID NOT NULL REFERENCES voice_sharing_settings(voice_id),
    rater_id        UUID NOT NULL REFERENCES users(id),
    rating          SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    review_text     TEXT,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (voice_id, rater_id)
);

CREATE INDEX idx_ratings_voice ON voice_ratings(voice_id);

-- ─────────────────────────────────────────────
-- Moderation Records
-- ─────────────────────────────────────────────
CREATE TABLE moderation_records (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voice_id            UUID NOT NULL REFERENCES voice_sharing_settings(voice_id),
    moderation_round    INT NOT NULL DEFAULT 1,
    stage               TEXT NOT NULL,            -- AUTO_MOD | HUMAN_REVIEW | APPEAL
    status              TEXT NOT NULL,            -- PENDING | APPROVED | REJECTED | ESCALATED
    moderator_id        UUID REFERENCES users(id),
    auto_copyright_score NUMERIC(4,3),
    auto_quality_score  NUMERIC(4,3),
    rejection_reason    TEXT,
    rejection_code      TEXT,                     -- copyright_violation|quality_below_threshold|inappropriate_metadata|other
    notes               TEXT,
    appeal_submitted_at TIMESTAMPTZ,
    appeal_notes        TEXT,
    resolved_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_mod_voice ON moderation_records(voice_id);
CREATE INDEX idx_mod_stage_status ON moderation_records(stage, status)
    WHERE status = 'PENDING';

-- ─────────────────────────────────────────────
-- Voice Reports (community flagging)
-- ─────────────────────────────────────────────
CREATE TABLE voice_reports (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voice_id        UUID NOT NULL REFERENCES voice_sharing_settings(voice_id),
    reporter_id     UUID NOT NULL REFERENCES users(id),
    report_reason   TEXT NOT NULL,                -- copyright|impersonation|offensive|spam|other
    description     TEXT,
    status          TEXT NOT NULL DEFAULT 'OPEN', -- OPEN|REVIEWED|DISMISSED
    reviewed_by     UUID REFERENCES users(id),
    reviewed_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(voice_id, reporter_id)                 -- one report per user per voice
);

-- ─────────────────────────────────────────────
-- Payout History
-- ─────────────────────────────────────────────
CREATE TABLE payout_history (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id          UUID NOT NULL REFERENCES users(id),
    period_month        DATE NOT NULL,
    gross_credits       NUMERIC(12,4) NOT NULL,
    platform_fee_credits NUMERIC(12,4) NOT NULL,
    net_credits         NUMERIC(12,4) NOT NULL,
    net_usd_cents       INT NOT NULL,
    stripe_transfer_id  TEXT,
    status              TEXT NOT NULL DEFAULT 'PENDING', -- PENDING|COMPLETED|FAILED
    created_at          TIMESTAMPTZ DEFAULT NOW(),
    completed_at        TIMESTAMPTZ,
    UNIQUE(creator_id, period_month)
);
```

---

## 10. Search Implementation (OpenSearch)

### 10.1 Index Design

**Index name:** `voice_library`
**OpenSearch version:** 2.x (Amazon OpenSearch Service)

### 10.2 Custom Arabic Analyzer

```json
{
  "settings": {
    "analysis": {
      "analyzer": {
        "arabic_voice_analyzer": {
          "type": "custom",
          "tokenizer": "standard",
          "filter": [
            "lowercase",
            "arabic_normalization",
            "arabic_stop",
            "arabic_stemmer",
            "dialect_synonym_filter",
            "arabic_keyword_repeat",
            "unique"
          ]
        },
        "arabic_search_analyzer": {
          "type": "custom",
          "tokenizer": "standard",
          "filter": [
            "lowercase",
            "arabic_normalization",
            "arabic_stop",
            "arabic_stemmer",
            "dialect_synonym_filter"
          ]
        },
        "latin_analyzer": {
          "type": "custom",
          "tokenizer": "standard",
          "filter": ["lowercase", "asciifolding", "stop", "snowball"]
        }
      },
      "filter": {
        "arabic_normalization": {
          "type": "arabic_normalization"
        },
        "arabic_stop": {
          "type": "stop",
          "stopwords": "_arabic_"
        },
        "arabic_stemmer": {
          "type": "stemmer",
          "language": "arabic"
        },
        "dialect_synonym_filter": {
          "type": "synonym",
          "synonyms": [
            "خليجي, gulf, جلفي => gulf",
            "مصري, egyptian, masri => egyptian",
            "شامي, levantine, شامية => levantine",
            "مغربي, maghrebi, darija => maghrebi",
            "فصحى, msa, فصيح => msa"
          ]
        }
      }
    }
  }
}
```

### 10.3 Index Mapping

```json
{
  "mappings": {
    "properties": {
      "voice_id":         { "type": "keyword" },
      "creator_id":       { "type": "keyword" },
      "workspace_id":     { "type": "keyword" },
      "display_name": {
        "type": "text",
        "analyzer": "latin_analyzer",
        "fields": { "keyword": { "type": "keyword" } }
      },
      "display_name_ar": {
        "type": "text",
        "analyzer": "arabic_voice_analyzer",
        "search_analyzer": "arabic_search_analyzer",
        "fields": { "keyword": { "type": "keyword" } }
      },
      "description": {
        "type": "text",
        "analyzer": "latin_analyzer"
      },
      "description_ar": {
        "type": "text",
        "analyzer": "arabic_voice_analyzer",
        "search_analyzer": "arabic_search_analyzer"
      },
      "tags": {
        "type": "text",
        "analyzer": "arabic_voice_analyzer",
        "fields": { "keyword": { "type": "keyword" } }
      },
      "category":         { "type": "keyword" },
      "language":         { "type": "keyword" },
      "dialect":          { "type": "keyword" },
      "accent":           { "type": "keyword" },
      "gender":           { "type": "keyword" },
      "age_range":        { "type": "keyword" },
      "quality_score":    { "type": "float" },
      "bayesian_rating":  { "type": "float" },
      "rating_count":     { "type": "integer" },
      "popularity_score": { "type": "float" },
      "total_uses_30d":   { "type": "integer" },
      "published_at":     { "type": "date" },
      "is_staff_pick":    { "type": "boolean" },
      "collection_ids":   { "type": "keyword" },
      "status":           { "type": "keyword" }
    }
  }
}
```

### 10.4 Query DSL — Full Text + Facets

```json
{
  "query": {
    "bool": {
      "must": [
        { "term": { "status": "PUBLISHED" } },
        {
          "multi_match": {
            "query": "صوت خليجي رجالي",
            "fields": [
              "display_name_ar^3",
              "display_name^2",
              "description_ar^2",
              "description",
              "tags^1.5"
            ],
            "type": "best_fields",
            "fuzziness": "AUTO"
          }
        }
      ],
      "filter": [
        { "terms": { "language": ["ar"] } },
        { "terms": { "dialect": ["gulf"] } },
        { "terms": { "gender": ["male"] } },
        { "range": { "quality_score": { "gte": 0.70 } } }
      ]
    }
  },
  "sort": [
    { "_score": { "order": "desc" } },
    { "popularity_score": { "order": "desc" } }
  ],
  "aggs": {
    "by_category": { "terms": { "field": "category", "size": 10 } },
    "by_dialect":  { "terms": { "field": "dialect",  "size": 10 } },
    "by_gender":   { "terms": { "field": "gender",   "size": 5  } },
    "quality_range": {
      "range": {
        "field": "quality_score",
        "ranges": [
          { "key": "excellent", "from": 0.90 },
          { "key": "good",      "from": 0.75, "to": 0.90 },
          { "key": "fair",      "from": 0.60, "to": 0.75 }
        ]
      }
    }
  },
  "from": 0,
  "size": 20,
  "_source": ["voice_id", "display_name", "display_name_ar", "category",
              "dialect", "gender", "quality_score", "bayesian_rating",
              "rating_count", "published_at", "creator_id"]
}
```

### 10.5 Index Sync Strategy

| Event | Action |
|---|---|
| `voice.share.published` | Full document upsert (`PUT /voice_library/_doc/\{voice_id\}`) |
| `voice.sharing.updated` (metadata edit) | Partial update (`POST /voice_library/_update/\{voice_id\}`) |
| `voice.share.unpublished` | Hard delete (`DELETE /voice_library/_doc/\{voice_id\}`) |
| `voice.share.suspended` | Partial update: `status=SUSPENDED` (filtered out by query `term: status=PUBLISHED`) |
| Daily popularity job | Bulk update `popularity_score`, `total_uses_30d`, `bayesian_rating` |

---

## 11. API Endpoints

### 11.1 Browse & Search

| Method | Path | Description | Auth |
|---|---|---|---|
| `GET` | `/v1/library/voices` | Search & filter voice library | Optional |
| `GET` | `/v1/library/voices/\{id\}` | Get single library voice detail | Optional |
| `GET` | `/v1/library/voices/\{id\}/preview` | Redirect to preview audio | Optional |
| `GET` | `/v1/library/collections` | List public collections | Optional |
| `GET` | `/v1/library/collections/\{id\}` | Get collection with voices | Optional |
| `GET` | `/v1/library/featured` | Staff picks + trending | Optional |

### 11.2 Sharing Management

| Method | Path | Description | Auth |
|---|---|---|---|
| `GET` | `/v1/voices/\{id\}/sharing` | Get sharing settings | Bearer JWT |
| `PATCH` | `/v1/voices/\{id\}/sharing` | Enable/disable sharing, set metadata | Bearer JWT |
| `POST` | `/v1/voices/\{id\}/sharing/submit` | Submit to moderation queue | Bearer JWT |
| `DELETE` | `/v1/voices/\{id\}/sharing` | Initiate unshare (notice period starts) | Bearer JWT |

**PATCH /v1/voices/\{id\}/sharing — Request Body:**
```json
{
  "sharing_enabled": true,
  "display_name": "Gulf Male Voice — Professional",
  "display_name_ar": "صوت خليجي رجالي — احترافي",
  "description": "Deep, authoritative Gulf Arabic male voice for narration and IVR.",
  "description_ar": "صوت رجالي خليجي عميق ومؤثر للسرد والاستجابة الصوتية.",
  "tags": ["خليجي", "رجالي", "سرد", "احترافي"],
  "category": "narration",
  "dialect": "gulf",
  "gender": "male",
  "age_range": "adult",
  "notice_period_days": 14,
  "accepted_terms_version": "v2.1"
}
```

### 11.3 Ratings & Collections

| Method | Path | Description | Auth |
|---|---|---|---|
| `POST` | `/v1/library/voices/\{id\}/rate` | Submit rating (1–5) + review | Bearer JWT |
| `PATCH` | `/v1/library/voices/\{id\}/rate` | Update existing rating | Bearer JWT |
| `DELETE` | `/v1/library/voices/\{id\}/rate` | Remove rating | Bearer JWT |
| `POST` | `/v1/library/collections` | Create user collection | Bearer JWT |
| `PATCH` | `/v1/library/collections/\{id\}` | Update collection | Bearer JWT |
| `DELETE` | `/v1/library/collections/\{id\}` | Delete collection | Bearer JWT |
| `POST` | `/v1/library/collections/\{id\}/voices` | Add voice to collection | Bearer JWT |
| `DELETE` | `/v1/library/collections/\{id\}/voices/\{voice_id\}` | Remove voice | Bearer JWT |

### 11.4 Moderation (Internal — Admin Only)

| Method | Path | Description | Auth |
|---|---|---|---|
| `GET` | `/internal/moderation/queue` | List pending review items | Admin JWT |
| `GET` | `/internal/moderation/voices/\{id\}` | Voice moderation detail | Admin JWT |
| `POST` | `/internal/moderation/voices/\{id\}/approve` | Approve for publishing | Admin JWT |
| `POST` | `/internal/moderation/voices/\{id\}/reject` | Reject with reason code | Admin JWT |
| `POST` | `/internal/moderation/voices/\{id\}/escalate` | Escalate to senior review | Admin JWT |
| `POST` | `/internal/moderation/voices/\{id\}/suspend` | Post-publish suspension | Admin JWT |
| `GET` | `/internal/moderation/appeals` | List active appeals | Admin JWT |
| `POST` | `/internal/moderation/voices/\{id\}/regenerate-preview` | Trigger preview regeneration | Admin JWT |

### 11.5 Reporting

| Method | Path | Description | Auth |
|---|---|---|---|
| `POST` | `/v1/library/voices/\{id\}/report` | Submit community report | Bearer JWT |

### 11.6 Rewards (Creator)

| Method | Path | Description | Auth |
|---|---|---|---|
| `GET` | `/v1/creator/rewards/balance` | Current pending reward balance | Bearer JWT |
| `GET` | `/v1/creator/rewards/history` | Paginated earnings history | Bearer JWT |
| `GET` | `/v1/creator/rewards/payouts` | Payout history | Bearer JWT |
| `POST` | `/v1/creator/rewards/connect-stripe` | Initiate Stripe Connect OAuth | Bearer JWT |
| `GET` | `/v1/creator/rewards/voices/\{id\}/stats` | Per-voice usage & earnings | Bearer JWT |

---

## 12. Credit Metering for Shared Voices

### 12.1 Integration with TTS Service (LLD-TTS-001)

When a consumer calls `POST /v1/tts/synthesize` with a `voice_id` that belongs to the Voice Library (i.e., `voice_source = library`), the TTS service includes additional metadata in the metering event:

```
tts.synthesize.completed {
  ...standard fields...,
  "voice_source": "library",
  "library_voice_id": "voice_lib_xyz",
  "creator_id": "user_abc",
  "creator_workspace_id": "ws_creator"
}
```

### 12.2 Metering Flow

```mermaid
sequenceDiagram
    participant Consumer
    participant TTS as TTS Service
    participant Billing as Billing Service\n(billing-and-metering-lld §4)
    participant Kafka
    participant RE as Rewards Engine
    participant RL as rewards_ledger

    Consumer->>TTS: POST /v1/tts/synthesize\n{ voice_id: "voice_lib_xyz", text: "..." }

    TTS->>Billing: gRPC DeductCredits\n{ workspace_id: consumer_ws, amount: chars×rate }
    Billing-->>TTS: { success: true, balance_remaining: 45000 }

    TTS-->>Consumer: audio stream (200 OK)

    TTS->>Kafka: emit tts.synthesize.completed\n{ voice_source: "library",\n  library_voice_id, creator_id,\n  credits_charged: 1500 }

    Kafka->>RE: consume tts.synthesize.completed
    RE->>RE: credits_earned = 1500 × reward_rate(creator_plan)
    RE->>RL: INSERT rewards_ledger\n{ creator_id, credits_earned, status: PENDING }
    RE->>Kafka: emit rewards.earned\n{ creator_id, credits_earned }
```

### 12.3 Credit Rate for Shared Voices

Shared library voices use the **same credit rate** as any other Professional Clone voice in the TTS service (cross-reference: `billing-and-metering-lld.md §5 — Credit Conversion Rates`). There is no premium or discount applied to library voices at the consumer level.

| Quality Tier | Credits per Character | Notes |
|---|---|---|
| Standard | 1.0 credit | Default for all shared voices |
| High Quality | 1.5 credits | Available for Business/Enterprise consumers |

### 12.4 Idempotency & Double-Deduction Prevention

- Each TTS job produces exactly one `tts.synthesize.completed` event keyed by `job_id` (ULID).
- The `rewards_ledger` table has a `UNIQUE(consumer_job_id)` constraint — duplicate events are silently ignored (INSERT ... ON CONFLICT DO NOTHING).
- The Billing Service maintains its own idempotency via `idempotency_key` as documented in `billing-and-metering-lld.md §3`.

---

## Appendix A: Cross-Reference Summary

| Reference | Section |
|---|---|
| LLD-TTS-001 (TTS Service) | §7 Preview Service (TTS invocation), §12 Metering |
| LLD-VCS-001 (Voice Cloning Service) | §4 Voice Sharing (Professional Clone requirement), §5 Moderation (quality scoring) |
| billing-and-metering-lld.md | §12 Credit Metering, §6 Rewards payout conversion |
| data-architecture.md | PostgreSQL (metadata), S3 (audio), OpenSearch (search), DynamoDB (metering events) |
| ADR-012 (Temporal) | §6.3 Payout Workflow |
| ADR-004 (Database Strategy) | §9 Data Model (Aurora PostgreSQL) |
| ADR-011 (Event-Driven Architecture) | §4, §6 Kafka event patterns |

## Appendix B: Environment Variables

| Variable | Description | Example |
|---|---|---|
| `OPENSEARCH_ENDPOINT` | OpenSearch cluster URL | `https://vpc-sawt-...es.amazonaws.com` |
| `OPENSEARCH_INDEX` | Voice library index name | `voice_library` |
| `PREVIEW_S3_BUCKET` | S3 bucket for preview audio | `sawt-voice-library-previews-prod` |
| `PREVIEW_CDN_BASE` | CloudFront base URL | `https://previews.sawt.ai` |
| `PREVIEW_CACHE_TTL_SECONDS` | Redis TTL for preview URLs | `604800` (7 days) |
| `REWARD_CREDIT_TO_USD_RATE` | Credits per USD (1000 = $1.00) | `1000` |
| `PAYOUT_MINIMUM_USD_CENTS` | Minimum payout in cents | `1000` ($10.00) |
| `NOTICE_PERIOD_DEFAULT_DAYS` | Default notice period | `7` |
| `MODERATION_AUTO_APPROVE_QUALITY_MIN` | Min quality score for auto-approve | `0.75` |
| `MODERATION_COPYRIGHT_REJECT_THRESHOLD` | Copyright score for auto-reject | `0.80` |
