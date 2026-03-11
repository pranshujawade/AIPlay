---
sidebar_position: 4
title: "Voice Cloning Service"
---

# Voice Cloning Service - Low-Level Design

**Document ID:** LLD-VCS-001  
**Version:** 1.0.0  
**Status:** Draft  
**Date:** 2026-03-11  
**Author:** Sawt AI Engineering Team  

---

## 1. Overview

### 1.1 Purpose
This document provides the low-level design for the Sawt AI Voice Cloning Service, which enables users to create custom AI voices through two distinct modes: **Instant Cloning** (real-time embedding extraction) and **Professional Cloning** (async fine-tuning with extended training).

### 1.2 Context & References
- **ADR-012**: Temporal for Async Workflows
- **ADR-005**: Model Serving Architecture
- **ADR-010**: Storage Strategy (S3 for samples, PostgreSQL for registry)
- **HLD Document**: Voice Cloning Service High-Level Design

### 1.3 Design Principles
- **Real-time availability**: Instant clones available immediately after upload
- **Quality-first validation**: Comprehensive audio quality checks before processing
- **Scalable training**: GPU cluster integration for professional training jobs
- **Compliance-ready**: Built-in consent management and legal audit trails
- **Dialect-aware**: Specialized handling for Arabic dialect variations

---

## 2. Service Architecture

### 2.1 Component Overview

```mermaid
flowchart TB
    subgraph "Client Layer"
        WEB[Web Dashboard]
        API[API Clients]
        SDK[Mobile SDK]
    end

    subgraph "API Gateway Layer"
        GW[API Gateway<br/>Rate Limiting / Auth]
    end

    subgraph "Voice Cloning Service"
        VCS[Voice Cloning API<br/>FastAPI]
        AVP[Audio Validation<br/>Pipeline]
        ICP[Instant Clone<br/>Processor]
        PCP[Professional Clone<br/>Processor]
        VDE[Voice Design<br/>Engine]
        CM[Consent<br/>Manager]
    end

    subgraph "Model Services"
        EMB[Embedding Service<br/>/embed]
        FT[Fine-tuning Service<br/>/fine-tune]
        QS[Quality Scoring<br/>Service]
    end

    subgraph "Workflow Engine"
        TEMP[Temporal Cluster<br/>Async Workflows]
    end

    subgraph "Storage Layer"
        S3[(S3 Buckets<br/>Sample Storage)]
        PG[(PostgreSQL<br/>Voice Registry)]
        REDIS[(Redis<br/>Cache / Sessions)]
    end

    subgraph "GPU Training Cluster"
        K8S[Kubernetes GPU Pool]
        TRAIN[Training Jobs]
    end

    WEB --> GW
    API --> GW
    SDK --> GW

    GW --> VCS

    VCS --> AVP
    VCS --> ICP
    VCS --> PCP
    VCS --> VDE
    VCS --> CM

    ICP --> EMB
    PCP --> TEMP
    TEMP --> K8S
    K8S --> TRAIN
    TRAIN --> FT

    AVP --> QS
    EMB --> PG
    FT --> PG
    FT --> S3

    VCS --> PG
    VCS --> S3
    VCS --> REDIS

    CM --> PG
```

### 2.2 Service Boundaries

| Service | Responsibility | Scaling Strategy |
|---------|---------------|------------------|
| Voice Cloning API | HTTP request handling, validation, orchestration | Horizontal (stateless) |
| Audio Validation Pipeline | SNR analysis, format checks, quality scoring | Horizontal (CPU-intensive) |
| Instant Clone Processor | Real-time embedding extraction | Horizontal with GPU nodes |
| Professional Clone Processor | Training job orchestration | Temporal worker pool |
| Voice Design Engine | Text-to-embedding generation | Horizontal |
| Consent Manager | Consent verification & storage | Horizontal |

---

## 3. Instant Clone Flow

### 3.1 Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant API as Voice Cloning API
    participant AV as Audio Validator
    participant S3 as S3 Storage
    participant EMB as Embedding Service
    participant PG as PostgreSQL
    participant CACHE as Redis

    C->>API: POST /v1/voices/instant-clone
    Note over C,API: Multipart: audio_file, name, description,<br/>consent_verified, dialect_hint

    API->>API: Validate request & auth
    API->>PG: Check voice limit (per user)
    PG-->>API: Voice count

    alt Voice limit exceeded
        API-->>C: 429 Too Many Voices
    end

    API->>AV: validate_audio(audio_file)
    Note over AV: SNR, duration, silence,<br/>format, quality score

    AV->>AV: Check file format (WAV, MP3, M4A, FLAC)
    AV->>AV: Check sample rate (≥16kHz)
    AV->>AV: Analyze SNR (≥20dB required)
    AV->>AV: Detect silence patterns
    AV->>AV: Measure duration (60s - 300s)
    AV->>AV: Compute quality_score (0-100)

    alt Validation Failed
        AV-->>API: ValidationReport(failed_checks[])
        API-->>C: 400 Validation Failed<br/>+ detailed report
    end

    AV-->>API: ValidationReport(passed, quality_score, metrics)

    API->>S3: upload_sample(voice_id, audio_file)
    S3-->>API: s3_uri, etag

    API->>PG: INSERT voice_record
    Note over PG: status: PROCESSING
    PG-->>API: voice_id

    API->>EMB: POST /embed (audio_bytes)
    Note over EMB: Extract speaker embedding<br/>using pre-trained model

    EMB-->>API: embedding_vector (256-dim)

    API->>PG: UPDATE voice SET<br/>embedding = $1,<br/>status = ACTIVE,<br/>quality_score = $2
    PG-->>API: Updated

    API->>CACHE: SET voice:$voice_id $voice_data EX 3600

    API-->>C: 201 Created<br/>{voice_id, status: ACTIVE,<br/>quality_score, ready: true}

    Note over C,API: Voice ready for TTS immediately
```

### 3.2 Validation Report Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "AudioValidationReport",
  "type": "object",
  "required": ["passed", "checks", "quality_score", "duration_seconds"],
  "properties": {
    "passed": {
      "type": "boolean",
      "description": "Whether all validation checks passed"
    },
    "checks": {
      "type": "object",
      "properties": {
        "format": {
          "type": "object",
          "properties": {
            "passed": { "type": "boolean" },
            "detected_format": { "type": "string", "enum": ["wav", "mp3", "m4a", "flac"] },
            "required_format": { "type": "string" }
          }
        },
        "sample_rate": {
          "type": "object",
          "properties": {
            "passed": { "type": "boolean" },
            "detected_hz": { "type": "integer" },
            "minimum_hz": { "type": "integer", "default": 16000 }
          }
        },
        "duration": {
          "type": "object",
          "properties": {
            "passed": { "type": "boolean" },
            "duration_seconds": { "type": "number" },
            "min_seconds": { "type": "number", "default": 60 },
            "max_seconds": { "type": "number", "default": 300 }
          }
        },
        "snr": {
          "type": "object",
          "properties": {
            "passed": { "type": "boolean" },
            "snr_db": { "type": "number" },
            "minimum_db": { "type": "number", "default": 20 }
          }
        },
        "silence": {
          "type": "object",
          "properties": {
            "passed": { "type": "boolean" },
            "leading_silence_seconds": { "type": "number" },
            "trailing_silence_seconds": { "type": "number" },
            "long_pause_count": { "type": "integer" },
            "max_acceptable_pause_seconds": { "type": "number", "default": 2.0 }
          }
        },
        "clipping": {
          "type": "object",
          "properties": {
            "passed": { "type": "boolean" },
            "clipping_percentage": { "type": "number" },
            "max_acceptable_percentage": { "type": "number", "default": 1.0 }
          }
        }
      }
    },
    "quality_score": {
      "type": "number",
      "minimum": 0,
      "maximum": 100,
      "description": "Overall quality score computed from all metrics"
    },
    "duration_seconds": {
      "type": "number"
    },
    "failed_checks": {
      "type": "array",
      "items": { "type": "string" }
    }
  }
}
```

---

## 4. Professional Clone Flow

### 4.1 Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant API as Voice Cloning API
    participant AV as Audio Validator
    participant S3 as S3 Storage
    participant TEMP as Temporal
    participant WORKER as Training Worker
    participant GPU as GPU Cluster
    participant PG as PostgreSQL
    participant WEBHOOK as Webhook Service

    C->>API: POST /v1/voices/professional-clone
    Note over C,API: {name, description, consent_verified,<br/>dialect, webhook_url}

    API->>API: Validate request & auth
    API->>PG: Create voice record
    PG-->>API: voice_id
    API-->>C: 202 Accepted<br/>{voice_id, status: PENDING_SAMPLES}

    loop Upload Samples (30+ min total)
        C->>API: POST /v1/voices/{voice_id}/samples
        Note over C,API: Multipart: audio_file, transcript

        API->>AV: validate_sample(audio_file)
        AV->>AV: All validation checks
        AV-->>API: ValidationReport

        alt Validation Failed
            API-->>C: 400 Sample Rejected
        end

        API->>S3: upload_sample(voice_id, sample_id, audio_file)
        S3-->>API: s3_uri

        API->>PG: INSERT sample record
        PG-->>API: sample_id

        API-->>C: 201 Sample Uploaded
    end

    C->>API: POST /v1/voices/{voice_id}/start-training
    API->>PG: Get all validated samples
    PG-->>API: samples[]

    alt Insufficient samples (< 30 min)
        API-->>C: 400 Insufficient audio data
    end

    API->>PG: UPDATE voice SET status = QUEUED
    API->>TEMP: StartWorkflow(ProfessionalTrainingWorkflow, voice_id)
    TEMP-->>API: workflow_id, run_id

    API->>PG: INSERT training_job record
    API-->>C: 200 Training Queued<br/>{job_id, workflow_id, status: QUEUED}

    TEMP->>WORKER: Execute Training Workflow
    WORKER->>PG: UPDATE job status = PREPARING

    WORKER->>S3: Download all samples
    S3-->>WORKER: audio_files[]

    WORKER->>WORKER: Preprocess dataset<br/>(normalize, chunk, augment)

    WORKER->>GPU: Submit training job
    Note over GPU: Fine-tuning base model<br/>with custom voice data
    GPU-->>WORKER: job_id

    WORKER->>PG: UPDATE job status = TRAINING<br/>SET gpu_job_id = $1

    loop Training Progress (every 30s)
        GPU-->>WORKER: Progress update
        WORKER->>PG: UPDATE progress_percent, loss_curve
        WORKER->>WEBHOOK: POST progress webhook
    end

    alt Training Failed
        GPU-->>WORKER: Failure
        WORKER->>PG: UPDATE status = FAILED<br/>SET error_message
        WORKER->>WEBHOOK: POST failure webhook
        WORKER->>TEMP: Workflow failure
    end

    GPU-->>WORKER: Training complete<br/>model_artifact

    WORKER->>S3: Upload model artifact
    S3-->>WORKER: model_s3_uri

    WORKER->>PG: UPDATE voice SET<br/>status = ACTIVE,<br/>model_artifact_uri = $1,<br/>training_completed_at = NOW()

    WORKER->>WORKER: Run quality evaluation<br/>(MOS scoring, similarity)
    WORKER->>PG: INSERT quality_metrics

    WORKER->>WEBHOOK: POST completion webhook
    Note over WEBHOOK: {voice_id, status: ACTIVE,<br/>model_uri, quality_metrics}

    WORKER->>TEMP: Workflow complete
```

### 4.2 Temporal Workflow Definition

```python
# professional_training_workflow.py
from temporalio import workflow
from dataclasses import dataclass
from typing import List, Optional
from datetime import timedelta

@dataclass
class TrainingInput:
    voice_id: str
    user_id: str
    sample_s3_uris: List[str]
    base_model_id: str
    webhook_url: Optional[str]
    dialect: Optional[str]

@dataclass
class TrainingOutput:
    voice_id: str
    status: str  # COMPLETED, FAILED
    model_artifact_uri: Optional[str]
    quality_metrics: dict
    error_message: Optional[str]

@workflow.defn
class ProfessionalTrainingWorkflow:
    """
    Temporal workflow for professional voice cloning.
    Handles async training job orchestration with progress tracking.
    """

    @workflow.run
    async def run(self, input: TrainingInput) -> TrainingOutput:
        # 1. Prepare training dataset
        dataset = await workflow.execute_activity(
            prepare_training_dataset,
            args=[input.sample_s3_uris, input.voice_id],
            start_to_close_timeout=timedelta(minutes=10),
            retry_policy=RetryPolicy(maximum_attempts=3)
        )

        # 2. Submit GPU training job
        gpu_job_id = await workflow.execute_activity(
            submit_gpu_training_job,
            args=[dataset, input.base_model_id, input.dialect],
            start_to_close_timeout=timedelta(minutes=5)
        )

        # 3. Monitor training with progress updates
        training_result = await workflow.execute_activity(
            monitor_training_job,
            args=[gpu_job_id],
            start_to_close_timeout=timedelta(hours=4),
            heartbeat_timeout=timedelta(minutes=2)
        )

        if training_result.status == "FAILED":
            await workflow.execute_activity(
                notify_webhook,
                args=[input.webhook_url, {"voice_id": input.voice_id, "status": "FAILED"}]
            )
            return TrainingOutput(
                voice_id=input.voice_id,
                status="FAILED",
                model_artifact_uri=None,
                quality_metrics={},
                error_message=training_result.error
            )

        # 4. Upload model artifact
        artifact_uri = await workflow.execute_activity(
            upload_model_artifact,
            args=[training_result.model_path, input.voice_id],
            start_to_close_timeout=timedelta(minutes=10)
        )

        # 5. Run quality evaluation
        quality_metrics = await workflow.execute_activity(
            evaluate_voice_quality,
            args=[artifact_uri, input.voice_id],
            start_to_close_timeout=timedelta(minutes=15)
        )

        # 6. Activate voice
        await workflow.execute_activity(
            activate_voice,
            args=[input.voice_id, artifact_uri, quality_metrics]
        )

        # 7. Send completion webhook
        if input.webhook_url:
            await workflow.execute_activity(
                notify_webhook,
                args=[input.webhook_url, {
                    "voice_id": input.voice_id,
                    "status": "ACTIVE",
                    "model_uri": artifact_uri,
                    "quality_metrics": quality_metrics
                }]
            )

        return TrainingOutput(
            voice_id=input.voice_id,
            status="COMPLETED",
            model_artifact_uri=artifact_uri,
            quality_metrics=quality_metrics,
            error_message=None
        )

    @workflow.signal
    async def cancel_training(self):
        """Signal to cancel ongoing training."""
        await workflow.execute_activity(
            cancel_gpu_job,
            args=[workflow.info().workflow_id]
        )
        raise workflow.CancelledError("Training cancelled by user")

    @workflow.query
    def get_progress(self) -> dict:
        """Query method for real-time progress checks."""
        return self._progress
```

---

## 5. Audio Validation Pipeline

### 5.1 Pipeline Architecture

```mermaid
flowchart LR
    subgraph "Input"
        AUDIO[Audio File]
    end

    subgraph "Validation Pipeline"
        direction TB
        FV[Format Validator]
        SR[Sample Rate Check]
        DV[Duration Validator]
        SNR[SNR Analyzer]
        SD[Silence Detector]
        CD[Clipping Detector]
        QS[Quality Scorer]
    end

    subgraph "Output"
        VR[Validation Report]
    end

    AUDIO --> FV
    FV -->|passed| SR
    FV -->|failed| VR
    SR -->|passed| DV
    SR -->|failed| VR
    DV -->|passed| SNR
    DV -->|failed| VR
    SNR -->|passed| SD
    SNR -->|failed| VR
    SD -->|passed| CD
    SD -->|failed| VR
    CD -->|passed| QS
    CD -->|failed| VR
    QS --> VR
```

### 5.2 Validation Algorithms

#### 5.2.1 SNR Analysis
```python
import numpy as np
import librosa

def analyze_snr(audio_path: str) -> dict:
    """
    Compute Signal-to-Noise Ratio using spectral gating method.
    Returns SNR in dB and quality assessment.
    """
    y, sr = librosa.load(audio_path, sr=None)

    # Compute short-time energy
    frame_length = int(sr * 0.025)  # 25ms frames
    hop_length = int(sr * 0.010)    # 10ms hop

    energy = np.array([
        np.sum(y[i:i+frame_length]**2)
        for i in range(0, len(y) - frame_length, hop_length)
    ])

    # Estimate noise floor from lowest 10% of frames
    noise_frames = int(len(energy) * 0.1)
    noise_energy = np.mean(np.partition(energy, noise_frames)[:noise_frames])

    # Signal energy (above noise floor)
    signal_energy = np.mean(energy[energy > noise_energy * 2])

    snr_linear = signal_energy / noise_energy if noise_energy > 0 else float('inf')
    snr_db = 10 * np.log10(snr_linear)

    return {
        "snr_db": round(snr_db, 2),
        "passed": snr_db >= 20.0,
        "signal_energy": float(signal_energy),
        "noise_energy": float(noise_energy)
    }
```

#### 5.2.2 Silence Detection
```python
def detect_silence(audio_path: str) -> dict:
    """
    Detect leading/trailing silence and long pauses.
    Uses energy-based thresholding.
    """
    y, sr = librosa.load(audio_path, sr=None)

    # Energy threshold (relative to max)
    threshold = 0.01 * np.max(np.abs(y))

    # Find speech segments
    is_speech = np.abs(y) > threshold

    # Leading silence
    leading_samples = 0
    for sample in is_speech:
        if not sample:
            leading_samples += 1
        else:
            break

    # Trailing silence
    trailing_samples = 0
    for sample in reversed(is_speech):
        if not sample:
            trailing_samples += 1
        else:
            break

    # Long pauses detection
    silence_runs = []
    current_run = 0
    for is_speech_sample in is_speech:
        if not is_speech_sample:
            current_run += 1
        else:
            if current_run > int(sr * 0.5):  # > 500ms
                silence_runs.append(current_run / sr)
            current_run = 0

    return {
        "leading_silence_seconds": round(leading_samples / sr, 3),
        "trailing_silence_seconds": round(trailing_samples / sr, 3),
        "long_pause_count": len(silence_runs),
        "max_pause_seconds": round(max(silence_runs), 3) if silence_runs else 0,
        "passed": (
            leading_samples / sr < 1.0 and
            trailing_samples / sr < 1.0 and
            len([p for p in silence_runs if p > 2.0]) == 0
        )
    }
```

#### 5.2.3 Quality Scoring Algorithm
```python
def compute_quality_score(validation_results: dict) -> dict:
    """
    Compute overall quality score (0-100) from validation metrics.
    Weighted combination of individual scores.
    """
    weights = {
        "snr": 0.25,
        "duration": 0.20,
        "silence": 0.20,
        "clipping": 0.20,
        "format": 0.15
    }

    # SNR score (20dB = 60, 40dB = 100)
    snr_db = validation_results["snr"]["snr_db"]
    snr_score = min(100, max(0, 60 + (snr_db - 20) * 2))

    # Duration score (optimal: 120-180s)
    duration = validation_results["duration"]["duration_seconds"]
    if 120 <= duration <= 180:
        duration_score = 100
    elif duration < 60:
        duration_score = duration / 60 * 50
    else:
        duration_score = max(0, 100 - abs(duration - 150) / 10)

    # Silence score
    silence = validation_results["silence"]
    silence_penalty = (
        silence["leading_silence_seconds"] * 5 +
        silence["trailing_silence_seconds"] * 5 +
        silence["long_pause_count"] * 10
    )
    silence_score = max(0, 100 - silence_penalty)

    # Clipping score
    clipping_pct = validation_results["clipping"]["clipping_percentage"]
    clipping_score = max(0, 100 - clipping_pct * 20)

    # Format score (binary)
    format_score = 100 if validation_results["format"]["passed"] else 0

    # Weighted total
    total_score = (
        weights["snr"] * snr_score +
        weights["duration"] * duration_score +
        weights["silence"] * silence_score +
        weights["clipping"] * clipping_score +
        weights["format"] * format_score
    )

    return {
        "quality_score": round(total_score, 1),
        "component_scores": {
            "snr": round(snr_score, 1),
            "duration": round(duration_score, 1),
            "silence": round(silence_score, 1),
            "clipping": round(clipping_score, 1),
            "format": format_score
        },
        "grade": _score_to_grade(total_score)
    }

def _score_to_grade(score: float) -> str:
    if score >= 90: return "EXCELLENT"
    if score >= 80: return "GOOD"
    if score >= 70: return "ACCEPTABLE"
    if score >= 60: return "POOR"
    return "REJECT"
```

---

## 6. Voice Registry Data Model

### 6.1 Entity Relationship Diagram

```mermaid
erDiagram
    USER ||--o{ VOICE : owns
    VOICE ||--o{ VOICE_SAMPLE : contains
    VOICE ||--o{ TRAINING_JOB : has
    VOICE ||--o{ VOICE_CONSENT : requires
    VOICE ||--o{ VOICE_EMBEDDING : has

    USER {
        uuid id PK
        string email
        string tier
        int max_voices
        timestamp created_at
    }

    VOICE {
        uuid id PK
        uuid user_id FK
        string name
        string description
        enum clone_mode "INSTANT|PROFESSIONAL|DESIGNED"
        enum status "PENDING|PROCESSING|ACTIVE|FAILED|ARCHIVED"
        float quality_score
        string dialect
        jsonb metadata
        timestamp created_at
        timestamp activated_at
    }

    VOICE_SAMPLE {
        uuid id PK
        uuid voice_id FK
        string s3_uri
        string transcript
        float duration_seconds
        jsonb validation_report
        enum status "PENDING|VALIDATED|REJECTED"
        timestamp uploaded_at
    }

    VOICE_EMBEDDING {
        uuid id PK
        uuid voice_id FK
        vector embedding "256-dim"
        string model_version
        timestamp created_at
    }

    TRAINING_JOB {
        uuid id PK
        uuid voice_id FK
        string temporal_workflow_id
        string gpu_job_id
        enum status "QUEUED|PREPARING|TRAINING|COMPLETED|FAILED|CANCELLED"
        int progress_percent
        jsonb loss_curve
        string model_artifact_uri
        string error_message
        timestamp started_at
        timestamp completed_at
    }

    VOICE_CONSENT {
        uuid id PK
        uuid voice_id FK
        boolean consent_verified
        string consent_type "SELF|THIRD_PARTY"
        string verification_method "VIDEO|DOCUMENT|DECLARATION"
        string verification_data_uri
        timestamp verified_at
        string verified_by
    }
```

### 6.2 PostgreSQL Schema

```sql
-- Enable pgvector extension for embeddings
CREATE EXTENSION IF NOT EXISTS vector;

-- Voices table
CREATE TABLE voices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    clone_mode VARCHAR(20) NOT NULL CHECK (clone_mode IN ('INSTANT', 'PROFESSIONAL', 'DESIGNED')),
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'ACTIVE', 'FAILED', 'ARCHIVED')),
    quality_score DECIMAL(4,2) CHECK (quality_score >= 0 AND quality_score <= 100),
    dialect VARCHAR(20),
    model_artifact_uri TEXT,
    embedding_id UUID,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    activated_at TIMESTAMP WITH TIME ZONE,

    CONSTRAINT valid_quality CHECK (quality_score IS NULL OR (quality_score >= 0 AND quality_score <= 100))
);

CREATE INDEX idx_voices_user_id ON voices(user_id);
CREATE INDEX idx_voices_status ON voices(status) WHERE status = 'ACTIVE';
CREATE INDEX idx_voices_dialect ON voices(dialect) WHERE dialect IS NOT NULL;

-- Voice samples table
CREATE TABLE voice_samples (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voice_id UUID NOT NULL REFERENCES voices(id) ON DELETE CASCADE,
    s3_uri TEXT NOT NULL,
    transcript TEXT,
    duration_seconds DECIMAL(6,2) NOT NULL,
    file_size_bytes BIGINT,
    validation_report JSONB,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'VALIDATED', 'REJECTED')),
    uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),

    CONSTRAINT positive_duration CHECK (duration_seconds > 0)
);

CREATE INDEX idx_voice_samples_voice_id ON voice_samples(voice_id);
CREATE INDEX idx_voice_samples_status ON voice_samples(status);

-- Voice embeddings table (using pgvector)
CREATE TABLE voice_embeddings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voice_id UUID NOT NULL UNIQUE REFERENCES voices(id) ON DELETE CASCADE,
    embedding VECTOR(256) NOT NULL,
    model_version VARCHAR(50) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create IVFFlat index for similarity search
CREATE INDEX idx_voice_embeddings_vector ON voice_embeddings
    USING ivfflat (embedding vector_cosine_ops)
    WITH (lists = 100);

-- Training jobs table
CREATE TABLE training_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voice_id UUID NOT NULL REFERENCES voices(id) ON DELETE CASCADE,
    temporal_workflow_id VARCHAR(100),
    temporal_run_id VARCHAR(100),
    gpu_job_id VARCHAR(100),
    status VARCHAR(20) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'PREPARING', 'TRAINING', 'COMPLETED', 'FAILED', 'CANCELLED')),
    progress_percent INTEGER DEFAULT 0 CHECK (progress_percent >= 0 AND progress_percent <= 100),
    loss_curve JSONB DEFAULT '[]',
    model_artifact_uri TEXT,
    error_message TEXT,
    webhook_url TEXT,
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_training_jobs_voice_id ON training_jobs(voice_id);
CREATE INDEX idx_training_jobs_status ON training_jobs(status);
CREATE INDEX idx_training_jobs_workflow ON training_jobs(temporal_workflow_id);

-- Consent management table
CREATE TABLE voice_consents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voice_id UUID NOT NULL UNIQUE REFERENCES voices(id) ON DELETE CASCADE,
    consent_verified BOOLEAN NOT NULL DEFAULT FALSE,
    consent_type VARCHAR(20) CHECK (consent_type IN ('SELF', 'THIRD_PARTY')),
    verification_method VARCHAR(20) CHECK (verification_method IN ('VIDEO', 'DOCUMENT', 'DECLARATION', 'BIOMETRIC')),
    verification_data_uri TEXT,
    legal_jurisdiction VARCHAR(50),
    verified_at TIMESTAMP WITH TIME ZONE,
    verified_by VARCHAR(100),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Voice quality metrics
CREATE TABLE voice_quality_metrics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voice_id UUID NOT NULL REFERENCES voices(id) ON DELETE CASCADE,
    mos_score DECIMAL(3,2) CHECK (mos_score >= 1 AND mos_score <= 5),
    similarity_score DECIMAL(4,3) CHECK (similarity_score >= 0 AND similarity_score <= 1),
    naturalness_score DECIMAL(4,3),
    intelligibility_score DECIMAL(4,3),
    test_sample_uri TEXT,
    evaluation_method VARCHAR(50),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Update triggers
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_voices_updated_at BEFORE UPDATE ON voices
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_training_jobs_updated_at BEFORE UPDATE ON training_jobs
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
```

---

## 7. Voice Design Integration

### 7.1 Text-to-Voice Flow

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant API as Voice Design API
    participant VDE as Voice Design Engine
    participant EMB as Embedding Generator
    participant PG as PostgreSQL

    C->>API: POST /v1/voices/design
    Note over C,API: {description, attributes}
    {
      "description": "Elderly Egyptian male",
      "attributes": {
        "age": "elderly",
        "gender": "male",
        "accent": "egyptian",
        "tone": "warm",
        "pace": "slow"
      }
    }

    API->>API: Validate description & attributes

    API->>VDE: generate_voice_embedding(attributes)
    Note over VDE: Use text-conditioned<br/>voice generation model

    VDE->>VDE: Parse attributes to latent space
    VDE->>EMB: Generate embedding from latent
    EMB-->>VDE: embedding_vector

    VDE-->>API: {embedding, preview_audio}

    API->>PG: INSERT voice record
    Note over PG: clone_mode: DESIGNED<br/>status: ACTIVE
    PG-->>API: voice_id

    API->>PG: INSERT voice_embedding

    API-->>C: 201 Created<br/>{voice_id, status: ACTIVE,<br/>preview_url, embedding_id}

    Note over C,API: Voice ready for TTS immediately
```

### 7.2 Voice Design Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "VoiceDesignRequest",
  "type": "object",
  "required": ["description"],
  "properties": {
    "name": {
      "type": "string",
      "maxLength": 100,
      "description": "Display name for the designed voice"
    },
    "description": {
      "type": "string",
      "maxLength": 500,
      "description": "Natural language description of the desired voice"
    },
    "attributes": {
      "type": "object",
      "properties": {
        "age": {
          "type": "string",
          "enum": ["child", "young", "middle", "elderly"]
        },
        "gender": {
          "type": "string",
          "enum": ["male", "female", "neutral"]
        },
        "accent": {
          "type": "string",
          "enum": [
            "egyptian", "gulf", "levantine", "maghrebi",
            "iraqi", "sudanese", "yemeni", "neutral"
          ]
        },
        "tone": {
          "type": "string",
          "enum": ["warm", "professional", "casual", "authoritative", "friendly", "neutral"]
        },
        "pace": {
          "type": "string",
          "enum": ["slow", "normal", "fast"]
        },
        "pitch": {
          "type": "string",
          "enum": ["low", "medium", "high"]
        },
        "emotion": {
          "type": "string",
          "enum": ["calm", "energetic", "serious", "cheerful", "neutral"]
        }
      }
    },
    "preview_text": {
      "type": "string",
      "description": "Custom text for voice preview (optional)"
    }
  }
}
```

---

## 8. Consent Management

### 8.1 Consent Verification Workflow

```mermaid
flowchart TB
    subgraph "Consent Types"
        SELF[Self-Consent<br/>Voice owner cloning own voice]
        THIRD[Third-Party Consent<br/>Cloning someone else's voice]
    end

    subgraph "Verification Methods"
        VID[Video Verification<br/>Recorded statement]
        DOC[Document Upload<br/>Signed release]
        DEC[Declaration<br/>Digital attestation]
        BIO[Biometric<br/>Liveness check]
    end

    subgraph "Consent Flow"
        START[Initiate Clone]
        SELECT[Select Consent Type]
        CHOOSE[Choose Verification Method]
        VERIFY[Submit Verification]
        REVIEW[Manual/Auto Review]
        APPROVE[Consent Approved]
        REJECT[Consent Rejected]
        STORE[Store Consent Record]
    end

    START --> SELECT
    SELECT --> SELF
    SELECT --> THIRD

    SELF --> CHOOSE
    THIRD --> CHOOSE

    CHOOSE --> VID
    CHOOSE --> DOC
    CHOOSE --> DEC
    CHOOSE --> BIO

    VID --> VERIFY
    DOC --> VERIFY
    DEC --> VERIFY
    BIO --> VERIFY

    VERIFY --> REVIEW
    REVIEW -->|passed| APPROVE
    REVIEW -->|failed| REJECT
    APPROVE --> STORE
    REJECT -->|retry| CHOOSE
```

### 8.2 Consent Storage Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "VoiceConsentRecord",
  "type": "object",
  "required": ["voice_id", "consent_verified", "consent_type"],
  "properties": {
    "id": {
      "type": "string",
      "format": "uuid"
    },
    "voice_id": {
      "type": "string",
      "format": "uuid"
    },
    "consent_verified": {
      "type": "boolean"
    },
    "consent_type": {
      "type": "string",
      "enum": ["SELF", "THIRD_PARTY"]
    },
    "verification_method": {
      "type": "string",
      "enum": ["VIDEO", "DOCUMENT", "DECLARATION", "BIOMETRIC"]
    },
    "verification_data": {
      "type": "object",
      "properties": {
        "video_uri": {
          "type": "string",
          "description": "S3 URI to verification video"
        },
        "document_uri": {
          "type": "string",
          "description": "S3 URI to signed document"
        },
        "declaration_text": {
          "type": "string",
          "description": "Text of digital declaration"
        },
        "biometric_session_id": {
          "type": "string",
          "description": "Reference to biometric verification session"
        },
        "liveness_score": {
          "type": "number",
          "description": "Biometric liveness confidence"
        }
      }
    },
    "legal_jurisdiction": {
      "type": "string",
      "description": "Legal jurisdiction for consent (e.g., 'UAE', 'KSA')"
    },
    "compliance_frameworks": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": ["GDPR", "CCPA", "PDPL", "SAMA"]
      }
    },
    "reviewed_by": {
      "type": "string",
      "description": "User ID or 'SYSTEM' for automated review"
    },
    "review_notes": {
      "type": "string"
    },
    "verified_at": {
      "type": "string",
      "format": "date-time"
    },
    "expires_at": {
      "type": "string",
      "format": "date-time",
      "description": "Consent expiration date if applicable"
    },
    "audit_trail": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "action": { "type": "string" },
          "timestamp": { "type": "string", "format": "date-time" },
          "actor": { "type": "string" },
          "details": { "type": "object" }
        }
      }
    }
  }
}
```

### 8.3 Legal Compliance Matrix

| Jurisdiction | Requirements | Verification Method | Retention Period |
|--------------|--------------|---------------------|------------------|
| UAE (PDPL) | Explicit consent, purpose limitation | Video or Document | 5 years |
| KSA (PDPL) | Consent + legitimate interest | Video or Biometric | 5 years |
| EU (GDPR) | Explicit consent, right to deletion | Any verified method | Until deletion request |
| US (CCPA) | Notice + opt-out for sale | Declaration acceptable | 3 years |

---

## 9. Sample Storage

### 9.1 S3 Organization

```mermaid
flowchart TB
    subgraph "S3 Buckets"
        RAW[sawt-voice-samples-raw]
        PROC[sawt-voice-samples-processed]
        MODELS[sawt-voice-models]
        CONSENT[sawt-voice-consent]
    end

    subgraph "Raw Samples Structure"
        RAW_USER[user_id=uuid/]
        RAW_VOICE[voice_id=uuid/]
        RAW_SAMPLE[sample_id=uuid.wav]
    end

    subgraph "Processed Structure"
        PROC_USER[user_id=uuid/]
        PROC_VOICE[voice_id=uuid/]
        PROC_NORM[normalized/]
        PROC_CHUNK[chunks/]
    end

    subgraph "Model Artifacts"
        MODEL_PROF[professional/]
        MODEL_VOICE[voice_id=uuid/]
        MODEL_FILE[model.pt]
        MODEL_CONFIG[config.json]
    end

    RAW --> RAW_USER
    RAW_USER --> RAW_VOICE
    RAW_VOICE --> RAW_SAMPLE

    PROC --> PROC_USER
    PROC_USER --> PROC_VOICE
    PROC_VOICE --> PROC_NORM
    PROC_VOICE --> PROC_CHUNK

    MODELS --> MODEL_PROF
    MODEL_PROF --> MODEL_VOICE
    MODEL_VOICE --> MODEL_FILE
    MODEL_VOICE --> MODEL_CONFIG
```

### 9.2 S3 Object Key Patterns

```
# Raw samples
s3://sawt-voice-samples-raw/{user_id}/{voice_id}/samples/{sample_id}.{ext}
s3://sawt-voice-samples-raw/{user_id}/{voice_id}/samples/{sample_id}.meta.json

# Processed/training data
s3://sawt-voice-samples-processed/{user_id}/{voice_id}/normalized/{sample_id}.wav
s3://sawt-voice-samples-processed/{user_id}/{voice_id}/chunks/{sample_id}_{chunk_idx}.wav

# Model artifacts
s3://sawt-voice-models/professional/{voice_id}/model.pt
s3://sawt-voice-models/professional/{voice_id}/config.json
s3://sawt-voice-models/professional/{voice_id}/checkpoint-{step}.pt

# Consent evidence
s3://sawt-voice-consent/{user_id}/{voice_id}/{consent_id}/video.mp4
s3://sawt-voice-consent/{user_id}/{voice_id}/{consent_id}/document.pdf
```

### 9.3 Encryption & Security

```json
{
  "encryption": {
    "server_side": {
      "algorithm": "AES-256",
      "key_management": "AWS KMS",
      "kms_key_id": "arn:aws:kms:region:account:key/voice-samples-key"
    },
    "client_side": {
      "enabled": true,
      "algorithm": "AES-256-GCM",
      "key_derivation": "PBKDF2"
    }
  },
  "access_control": {
    "bucket_policy": {
      "block_public_access": true,
      "enforce_ssl": true
    },
    "iam_policy": {
      "principle": "least_privilege",
      "service_roles": ["voice-cloning-service", "training-worker"]
    }
  },
  "retention": {
    "raw_samples": "7 years",
    "processed_data": "1 year after voice deletion",
    "model_artifacts": "Until voice deleted",
    "consent_evidence": "10 years"
  }
}
```

---

## 10. API Endpoints

### 10.1 Voice Management Endpoints

```yaml
openapi: 3.0.0
info:
  title: Sawt AI Voice Cloning API
  version: 1.0.0

paths:
  # Instant Cloning
  /v1/voices/instant-clone:
    post:
      summary: Create instant voice clone
      description: Upload audio sample and create voice embedding in real-time
      requestBody:
        content:
          multipart/form-data:
            schema:
              type: object
              required: [audio_file, name, consent_verified]
              properties:
                audio_file:
                  type: string
                  format: binary
                  description: Audio file (WAV, MP3, M4A, FLAC)
                name:
                  type: string
                  maxLength: 100
                description:
                  type: string
                  maxLength: 500
                consent_verified:
                  type: boolean
                dialect:
                  type: string
                  enum: [egyptian, gulf, levantine, maghrebi, iraqi, sudanese, yemeni]
      responses:
        201:
          description: Voice created successfully
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Voice'
        400:
          description: Validation failed
        429:
          description: Voice limit exceeded

  # Professional Cloning
  /v1/voices/professional-clone:
    post:
      summary: Initiate professional voice clone
      description: Create voice record for professional training
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [name, consent_verified]
              properties:
                name: { type: string }
                description: { type: string }
                consent_verified: { type: boolean }
                dialect: { type: string }
                webhook_url: { type: string, format: uri }
      responses:
        202:
          description: Voice creation initiated
          content:
            application/json:
              schema:
                type: object
                properties:
                  voice_id: { type: string, format: uuid }
                  status: { type: string, enum: [PENDING_SAMPLES] }

  /v1/voices/{voice_id}/samples:
    post:
      summary: Upload voice sample
      requestBody:
        content:
          multipart/form-data:
            schema:
              type: object
              required: [audio_file]
              properties:
                audio_file:
                  type: string
                  format: binary
                transcript:
                  type: string
                  description: Optional transcript of the audio
      responses:
        201:
          description: Sample uploaded

    get:
      summary: List voice samples
      responses:
        200:
          description: List of samples

  /v1/voices/{voice_id}/start-training:
    post:
      summary: Start professional training
      description: Queue training job after all samples uploaded
      responses:
        200:
          description: Training queued
          content:
            application/json:
              schema:
                type: object
                properties:
                  job_id: { type: string, format: uuid }
                  workflow_id: { type: string }
                  status: { type: string, enum: [QUEUED] }

  # Voice Design
  /v1/voices/design:
    post:
      summary: Design voice from description
      requestBody:
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/VoiceDesignRequest'
      responses:
        201:
          description: Voice designed

  # CRUD Operations
  /v1/voices:
    get:
      summary: List voices
      parameters:
        - name: status
          in: query
          schema:
            type: string
            enum: [ACTIVE, PENDING, PROCESSING, FAILED]
        - name: clone_mode
          in: query
          schema:
            type: string
            enum: [INSTANT, PROFESSIONAL, DESIGNED]
      responses:
        200:
          description: List of voices

  /v1/voices/{voice_id}:
    get:
      summary: Get voice details
      responses:
        200:
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Voice'

    patch:
      summary: Update voice metadata
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                name: { type: string }
                description: { type: string }
      responses:
        200:
          description: Voice updated

    delete:
      summary: Delete voice
      responses:
        204:
          description: Voice deleted

  # Training Job Management
  /v1/voices/{voice_id}/training-jobs:
    get:
      summary: List training jobs for voice
      responses:
        200:
          description: List of training jobs

  /v1/training-jobs/{job_id}:
    get:
      summary: Get training job details
      responses:
        200:
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/TrainingJob'

  /v1/training-jobs/{job_id}/cancel:
    post:
      summary: Cancel training job
      responses:
        200:
          description: Job cancelled

  /v1/training-jobs/{job_id}/progress:
    get:
      summary: Get real-time training progress
      responses:
        200:
          content:
            application/json:
              schema:
                type: object
                properties:
                  progress_percent: { type: integer }
                  current_step: { type: string }
                  loss: { type: number }
                  eta_seconds: { type: integer }

  # Consent Management
  /v1/voices/{voice_id}/consent:
    post:
      summary: Submit consent verification
      requestBody:
        content:
          multipart/form-data:
            schema:
              type: object
              properties:
                consent_type: { type: string, enum: [SELF, THIRD_PARTY] }
                verification_method: { type: string, enum: [VIDEO, DOCUMENT, DECLARATION] }
                verification_file: { type: string, format: binary }
                declaration_text: { type: string }
      responses:
        201:
          description: Consent submitted

    get:
      summary: Get consent status
      responses:
        200:
          description: Consent details

components:
  schemas:
    Voice:
      type: object
      properties:
        id: { type: string, format: uuid }
        name: { type: string }
        description: { type: string }
        clone_mode: { type: string, enum: [INSTANT, PROFESSIONAL, DESIGNED] }
        status: { type: string, enum: [PENDING, PROCESSING, ACTIVE, FAILED, ARCHIVED] }
        quality_score: { type: number }
        dialect: { type: string }
        created_at: { type: string, format: date-time }
        activated_at: { type: string, format: date-time }

    TrainingJob:
      type: object
      properties:
        id: { type: string, format: uuid }
        voice_id: { type: string, format: uuid }
        status: { type: string, enum: [QUEUED, PREPARING, TRAINING, COMPLETED, FAILED, CANCELLED] }
        progress_percent: { type: integer }
        loss_curve: { type: array, items: { type: number } }
        started_at: { type: string, format: date-time }
        completed_at: { type: string, format: date-time }

    VoiceDesignRequest:
      type: object
      required: [description]
      properties:
        name: { type: string }
        description: { type: string }
        attributes:
          type: object
          properties:
            age: { type: string, enum: [child, young, middle, elderly] }
            gender: { type: string, enum: [male, female, neutral] }
            accent: { type: string }
            tone: { type: string }
            pace: { type: string }
```

---

## 11. Training Job Management

### 11.1 GPU Resource Allocation

```mermaid
flowchart TB
    subgraph "Training Job Queue"
        QUEUE[Priority Queue]
    end

    subgraph "GPU Pool"
        GPU1[GPU Node 1<br/>A100 80GB]
        GPU2[GPU Node 2<br/>A100 80GB]
        GPU3[GPU Node N<br/>A100 40GB]
    end

    subgraph "Job Scheduler"
        SCHED[Kubernetes Scheduler]
        AUTOSCALER[Cluster Autoscaler]
    end

    QUEUE --> SCHED
    SCHED --> GPU1
    SCHED --> GPU2
    SCHED --> GPU3

    GPU1 -->|metrics| AUTOSCALER
    GPU2 -->|metrics| AUTOSCALER
    GPU3 -->|metrics| AUTOSCALER
    AUTOSCALER -->|scale| GPU_POOL[Cloud GPU Provider]
```

### 11.2 Training Configuration

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "TrainingJobConfig",
  "type": "object",
  "properties": {
    "base_model": {
      "type": "string",
      "default": "sawt-base-v2",
      "description": "Base model to fine-tune"
    },
    "training": {
      "type": "object",
      "properties": {
        "batch_size": {
          "type": "integer",
          "default": 16,
          "minimum": 4,
          "maximum": 64
        },
        "learning_rate": {
          "type": "number",
          "default": 0.0001,
          "minimum": 0.00001,
          "maximum": 0.001
        },
        "epochs": {
          "type": "integer",
          "default": 100,
          "minimum": 50,
          "maximum": 500
        },
        "warmup_steps": {
          "type": "integer",
          "default": 1000
        },
        "gradient_accumulation_steps": {
          "type": "integer",
          "default": 4
        },
        "mixed_precision": {
          "type": "boolean",
          "default": true
        }
      }
    },
    "data": {
      "type": "object",
      "properties": {
        "augmentation": {
          "type": "boolean",
          "default": true
        },
        "noise_injection": {
          "type": "number",
          "default": 0.001
        },
        "pitch_shift_range": {
          "type": "array",
          "items": { "type": "number" },
          "default": [-0.5, 0.5]
        }
      }
    },
    "resources": {
      "type": "object",
      "properties": {
        "gpu_type": {
          "type": "string",
          "enum": ["a100-80gb", "a100-40gb", "h100"],
          "default": "a100-80gb"
        },
        "gpu_count": {
          "type": "integer",
          "default": 1,
          "minimum": 1,
          "maximum": 8
        },
        "memory_gb": {
          "type": "integer",
          "default": 64
        }
      }
    },
    "checkpointing": {
      "type": "object",
      "properties": {
        "save_every_n_steps": {
          "type": "integer",
          "default": 500
        },
        "keep_last_n_checkpoints": {
          "type": "integer",
          "default": 3
        }
      }
    }
  }
}
```

### 11.3 Failure Handling & Retry Logic

```python
# training_failure_handler.py
from temporalio import workflow
from temporalio.common import RetryPolicy
from datetime import timedelta

class TrainingFailureHandler:
    """
    Handles various failure scenarios in training jobs.
    """

    FAILURE_CATEGORIES = {
        "TRANSIENT": ["GPU_OOM", "NETWORK_ERROR", "CHECKPOINT_CORRUPTED"],
        "RETRYABLE": ["DATA_LOADING_ERROR", "VALIDATION_FAILED"],
        "FATAL": ["INVALID_DATASET", "MODEL_DIVERGENCE", "LICENSE_EXPIRED"]
    }

    @staticmethod
    async def handle_failure(error: TrainingError, context: JobContext) -> FailureAction:
        category = TrainingFailureHandler._categorize(error)

        if category == "TRANSIENT":
            # Automatic retry with backoff
            return FailureAction(
                action="RETRY",
                delay=timedelta(minutes=5 * (context.attempt + 1)),
                config_adjustments={
                    "batch_size": max(4, context.config.batch_size // 2),
                    "gradient_checkpointing": True
                }
            )

        elif category == "RETRYABLE":
            # Requires manual intervention or data fix
            await workflow.execute_activity(
                notify_ops,
                args=[context.job_id, error],
                start_to_close_timeout=timedelta(minutes=5)
            )
            return FailureAction(
                action="WAIT_FOR_INTERVENTION",
                timeout=timedelta(hours=24)
            )

        else:  # FATAL
            return FailureAction(
                action="FAIL",
                notify_user=True,
                cleanup_resources=True
            )

    @staticmethod
    def _categorize(error: TrainingError) -> str:
        for category, codes in TrainingFailureHandler.FAILURE_CATEGORIES.items():
            if error.code in codes:
                return category
        return "RETRYABLE"  # Default to retryable
```

---

## 12. Voice Quality Metrics

### 12.1 Quality Evaluation Pipeline

```mermaid
flowchart TB
    subgraph "Quality Evaluation"
        INPUT[Voice Model]

        MOS[MOS Scoring<br/>Mean Opinion Score]
        SIM[Similarity Scoring<br/>vs Reference]
        NAT[Naturalness Score]
        INT[Intelligibility Score]

        INPUT --> MOS
        INPUT --> SIM
        INPUT --> NAT
        INPUT --> INT

        MOS --> AGG[Aggregate Metrics]
        SIM --> AGG
        NAT --> AGG
        INT --> AGG

        AGG --> REPORT[Quality Report]
    end

    subgraph "Test Corpus"
        ARABIC[Arabic Text Corpus]
        DIALECT[Dialect-specific Phrases]
        PHONETIC[Phonetic Coverage]
    end

    ARABIC --> INPUT
    DIALECT --> INPUT
    PHONETIC --> INPUT
```

### 12.2 Quality Metrics Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "VoiceQualityReport",
  "type": "object",
  "required": ["voice_id", "evaluation_timestamp"],
  "properties": {
    "voice_id": { "type": "string", "format": "uuid" },
    "evaluation_timestamp": { "type": "string", "format": "date-time" },
    "mos_scores": {
      "type": "object",
      "properties": {
        "overall": { "type": "number", "minimum": 1, "maximum": 5 },
        "naturalness": { "type": "number", "minimum": 1, "maximum": 5 },
        "similarity": { "type": "number", "minimum": 1, "maximum": 5 },
        "intelligibility": { "type": "number", "minimum": 1, "maximum": 5 }
      }
    },
    "objective_metrics": {
      "type": "object",
      "properties": {
        "mel_cepstral_distortion": { "type": "number" },
        "fundamental_frequency_rmse": { "type": "number" },
        "voice_conversion_similarity": { "type": "number" },
        "speaker_embedding_distance": { "type": "number" }
      }
    },
    "dialect_specific": {
      "type": "object",
      "properties": {
        "dialect": { "type": "string" },
        "phoneme_coverage": { "type": "number" },
        "prosody_accuracy": { "type": "number" }
      }
    },
    "ab_test_results": {
      "type": "object",
      "properties": {
        "baseline_voice_id": { "type": "string" },
        "preference_score": { "type": "number" },
        "sample_size": { "type": "integer" }
      }
    }
  }
}
```

### 12.3 A/B Testing Framework

```python
class VoiceABTest:
    """
    A/B testing framework for voice quality comparison.
    """

    def __init__(self, test_id: str, control_voice: str, treatment_voice: str):
        self.test_id = test_id
        self.control_voice = control_voice
        self.treatment_voice = treatment_voice

    async def generate_test_samples(self, test_phrases: List[str]) -> dict:
        """Generate paired audio samples for comparison."""
        samples = {}
        for phrase in test_phrases:
            control_audio = await tts.generate(
                text=phrase,
                voice_id=self.control_voice
            )
            treatment_audio = await tts.generate(
                text=phrase,
                voice_id=self.treatment_voice
            )
            samples[phrase] = {
                "control": control_audio,
                "treatment": treatment_audio
            }
        return samples

    async def collect_ratings(self, samples: dict, raters: List[str]) -> dict:
        """Collect human ratings through rating interface."""
        ratings = []
        for rater in raters:
            for phrase, audio_pair in samples.items():
                # Randomize order to prevent bias
                order = random.choice(["control_first", "treatment_first"])
                rating = await self._present_for_rating(
                    rater_id=rater,
                    audio_pair=audio_pair,
                    order=order,
                    criteria=["naturalness", "similarity", "preference"]
                )
                ratings.append(rating)

        return self._compute_statistics(ratings)

    def _compute_statistics(self, ratings: List[dict]) -> dict:
        """Compute statistical significance of results."""
        control_scores = [r["control_score"] for r in ratings]
        treatment_scores = [r["treatment_score"] for r in ratings]

        t_stat, p_value = stats.ttest_rel(control_scores, treatment_scores)

        return {
            "control_mean": np.mean(control_scores),
            "treatment_mean": np.mean(treatment_scores),
            "difference": np.mean(treatment_scores) - np.mean(control_scores),
            "p_value": p_value,
            "significant": p_value < 0.05,
            "sample_size": len(ratings)
        }
```

---

## 13. Arabic Dialect Handling

### 13.1 Dialect-Specific Considerations

```mermaid
flowchart TB
    subgraph "Arabic Dialect Support"
        DIALECTS[Supported Dialects]

        EGY[Egyptian<br/>مصري]
        GULF[Gulf<br/>خليجي]
        LEV[Levantine<br/>شامي]
        MAGH[Maghrebi<br/>مغربي]
        IRAQ[Iraqi<br/>عراقي]
        SUD[Sudanese<br/>سوداني]
        YEM[Yemeni<br/>يمني]
        MSA[MSA<br/>فصحى]
    end

    subgraph "Cloning Adaptations"
        PHONEME[Phoneme Mapping]
        PROSODY[Prosody Models]
        LEXICON[Lexicon Coverage]
    end

    DIALECTS --> EGY
    DIALECTS --> GULF
    DIALECTS --> LEV
    DIALECTS --> MAGH
    DIALECTS --> IRAQ
    DIALECTS --> SUD
    DIALECTS --> YEM
    DIALECTS --> MSA

    EGY --> PHONEME
    GULF --> PHONEME
    LEV --> PHONEME
    MAGH --> PHONEME

    EGY --> PROSODY
    GULF --> PROSODY
    LEV --> PROSODY
    MAGH --> PROSODY

    EGY --> LEXICON
    GULF --> LEXICON
    LEV --> LEXICON
    MAGH --> LEXICON
```

### 13.2 Dialect Configuration

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "DialectConfiguration",
  "type": "object",
  "properties": {
    "dialect": {
      "type": "string",
      "enum": ["egyptian", "gulf", "levantine", "maghrebi", "iraqi", "sudanese", "yemeni", "msa"]
    },
    "phoneme_set": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Dialect-specific phoneme inventory"
    },
    "prosody_model": {
      "type": "string",
      "description": "Reference to dialect prosody model"
    },
    "lexicon_path": {
      "type": "string",
      "description": "Path to dialect lexicon"
    },
    "validation_rules": {
      "type": "object",
      "properties": {
        "minimum_duration_per_phoneme": {
          "type": "number",
          "default": 0.05
        },
        "required_phoneme_coverage": {
          "type": "number",
          "default": 0.8
        },
        "dialect_specific_checks": {
          "type": "array",
          "items": { "type": "string" }
        }
      }
    },
    "training_adjustments": {
      "type": "object",
      "properties": {
        "learning_rate_multiplier": {
          "type": "number",
          "default": 1.0
        },
        "phoneme_loss_weight": {
          "type": "number",
          "default": 1.0
        },
        "prosody_loss_weight": {
          "type": "number",
          "default": 1.0
        }
      }
    }
  }
}
```

### 13.3 Dialect-Specific Validation Rules

| Dialect | Key Phonemes | Prosody Characteristics | Validation Focus |
|---------|--------------|------------------------|------------------|
| Egyptian | ق→ء, ج→g | Distinct stress patterns | ق pronunciation |
| Gulf | ك→č, ق→g | Longer vowel durations | Vowel length consistency |
| Levantine | ق→ء/ك | Syllable-timed | Inter-dialect variation |
| Maghrebi | ڤ, پ, گ | French influence markers | Foreign phoneme handling |
| Iraqi | چ, گ | Unique vowel system | Kurdish/Arabic mix |

---

## 14. Cross-Reference Matrix

| LLD Section | ADR Reference | Implementation Notes |
|-------------|---------------|---------------------|
| Service Architecture | ADR-012 | Temporal for async workflows |
| Audio Validation | ADR-005 | Model serving for quality scoring |
| Sample Storage | ADR-010 | S3 with KMS encryption |
| Voice Registry | ADR-010 | PostgreSQL with pgvector |
| Training Jobs | ADR-012 | Temporal workflows for GPU jobs |
| Consent Management | ADR-011 | Compliance framework integration |

---

## 15. Appendix

### 15.1 Error Codes

| Code | Description | HTTP Status | Retryable |
|------|-------------|-------------|-----------|
| VCS-001 | Invalid audio format | 400 | No |
| VCS-002 | Audio validation failed | 400 | No |
| VCS-003 | Insufficient audio duration | 400 | No |
| VCS-004 | SNR below threshold | 400 | No |
| VCS-005 | Voice limit exceeded | 429 | Yes |
| VCS-006 | Training job failed | 500 | Depends |
| VCS-007 | GPU resource unavailable | 503 | Yes |
| VCS-008 | Consent verification required | 403 | No |

### 15.2 Rate Limits

| Endpoint | Rate Limit | Burst |
|----------|-----------|-------|
| POST /v1/voices/instant-clone | 10/min | 20 |
| POST /v1/voices/professional-clone | 5/min | 10 |
| POST /v1/voices/\{id\}/samples | 60/min | 100 |
| GET /v1/voices | 120/min | 200 |

---

**Document History:**

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0.0 | 2026-03-11 | Sawt AI Team | Initial LLD |
