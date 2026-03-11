---
sidebar_position: 7
title: "Dubbing Pipeline"
---

# Dubbing Pipeline — Low-Level Design

**Document:** `docs/04-lld/dubbing-pipeline-lld.md`
**Service:** Dubbing Pipeline Orchestrator
**Last Updated:** 2026-03-12
**Status:** Approved

---

## Table of Contents

1. [Overview](#overview)
2. [Pipeline Architecture](#pipeline-architecture)
3. [Temporal Workflow Definition](#temporal-workflow-definition)
4. [Step Details](#step-details)
5. [Video Processing](#video-processing)
6. [Voice Matching](#voice-matching)
7. [Progress Tracking](#progress-tracking)
8. [API Endpoints](#api-endpoints)
9. [Supported Formats](#supported-formats)
10. [Metering](#metering)
11. [Error Recovery](#error-recovery)
12. [Database Schema](#database-schema)

---

## 1. Overview

The Sawt AI Dubbing Pipeline converts audio/video content from a source language to a target language while preserving the original speaker's voice characteristics (timbre, prosody, emotional tone). The pipeline is an asynchronous, multi-step process orchestrated by Temporal (ADR-012).

**Core principle:** Each step is independently retryable, observable, and compensatable via the Saga pattern. No step assumes synchronous completion; all I/O is mediated through S3 object references.

### Key Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Orchestration | Temporal Cloud | Durable execution, built-in retry, saga support |
| Audio/Video I/O | AWS S3 presigned URLs | Large binary transfer, decoupled services |
| STT | Whisper large-v3 + Azure Speech | Accuracy + speaker diarization |
| Translation | DeepL + GPT-4o for context | Quality + terminology consistency |
| TTS | Sawt internal TTS service | Voice cloning support |
| Alignment | WhisperX forced alignment | Phoneme-level sync |
| FFmpeg version | 6.x | AV1/OPUS support |

---

## 2. Pipeline Architecture

### 2.1 End-to-End Flow

```mermaid
flowchart TD
    A([Client POST /v1/dub]) --> B[API Gateway]
    B --> C[Dubbing API Service]
    C --> D[(PostgreSQL\njobs table)]
    C --> E[Temporal: StartWorkflow\nDubbingWorkflow]
    E --> F

    subgraph WORKFLOW["Temporal Workflow: DubbingWorkflow"]
        F[Step 1: Extract Audio\nFFmpeg demux] --> G[Step 2: STT\nWhisper + Diarize]
        G --> H[Step 3: Translate\nDeepL + GPT-4o]
        H --> I

        subgraph PARALLEL["Parallel Activities"]
            I1[Step 4a: Voice Match\nEmbed + Cosine Sim]
            I2[Step 4b: Subtitle Gen\nSRT / VTT from transcript]
        end

        I --> I1 & I2
        I1 --> J[Step 5: TTS Synthesis\nSawt TTS per segment]
        I2 --> K[(S3: subtitles)]
        J --> L[Step 6: Forced Alignment\nWhisperX align]
        L --> M[Step 7: Audio Mix\nSox + FFmpeg loudnorm]
        M --> N[Step 8: Video Re-mux\nFFmpeg + subtitle embed]
        N --> O[Step 9: Deliver\nS3 upload + CDN signed URL]
    end

    O --> P[Webhook Notify\nPOST to client callback]
    O --> Q[EventBridge: metering.job.completed]
    Q --> R[Metering Lambda]
    R --> S[(DynamoDB\nmetering_events)]

    style PARALLEL fill:#f0f4ff,stroke:#6366f1
    style WORKFLOW fill:#f9fafb,stroke:#94a3b8
```

### 2.2 Decision Points & Branching

```mermaid
flowchart LR
    A[Input File] --> B{Has Video\nTrack?}
    B -->|Yes - MP4/MOV| C[Extract Audio\nFFmpeg -vn]
    B -->|No - WAV/MP3/M4A| D[Use Directly\nas audio input]
    C --> E{Multi-speaker?}
    D --> E
    E -->|Yes - diarization| F[Speaker Diarization\npyannote.audio 3.x]
    E -->|No - single speaker| G[Skip Diarization\nsingle segment stream]
    F --> H[STT per speaker]
    G --> H
    H --> I{Translation\nquality gate}
    I -->|BLEU > 0.72| J[Proceed to TTS]
    I -->|BLEU ≤ 0.72| K[Flag for Review\nor retry with GPT-4o]
    K --> J
```

---

## 3. Temporal Workflow Definition

### 3.1 Workflow Code Structure

```typescript
// workflows/dubbing-workflow.ts

import {
  proxyActivities, defineSignal, defineQuery,
  setHandler, condition, sleep,
  CancellationScope, isCancellation
} from '@temporalio/workflow';
import type { DubbingActivities } from '../activities/dubbing-activities';

// --- Type Definitions ---

export interface DubbingWorkflowInput {
  jobId: string;
  sourceS3Key: string;
  sourceLang: string;
  targetLang: string;
  voiceMatchStrategy: 'auto' | 'manual' | 'clone';
  outputFormats: Array<'video' | 'audio' | 'srt' | 'vtt'>;
  callbackUrl?: string;
  userId: string;
  orgId: string;
}

export interface DubbingWorkflowState {
  currentStep: PipelineStep;
  stepProgress: Record<PipelineStep, StepStatus>;
  estimatedCompletionMs: number;
  artifacts: Record<string, string>; // step -> s3Key
  error?: string;
}

export type PipelineStep =
  | 'extract_audio' | 'stt' | 'translate'
  | 'voice_match' | 'subtitle_gen' | 'tts_synthesis'
  | 'forced_alignment' | 'audio_mix' | 'video_remux' | 'deliver';

export type StepStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';

// --- Signals & Queries ---

export const cancelSignal    = defineSignal('cancel');
export const pauseSignal     = defineSignal('pause');
export const resumeSignal    = defineSignal('resume');

export const statusQuery     = defineQuery<DubbingWorkflowState>('status');
export const progressQuery   = defineQuery<number>('progress'); // 0-100

// --- Activity Proxies with Retry Policies ---

const FAST_ACTIVITIES = proxyActivities<DubbingActivities>({
  startToCloseTimeout: '5m',
  retry: { maximumAttempts: 3, initialInterval: '2s', backoffCoefficient: 2 }
});

const HEAVY_ACTIVITIES = proxyActivities<DubbingActivities>({
  startToCloseTimeout: '30m',
  scheduleToCloseTimeout: '2h',
  retry: { maximumAttempts: 2, initialInterval: '10s', backoffCoefficient: 2,
           nonRetryableErrorTypes: ['ValidationError', 'UnsupportedFormatError'] }
});

const TTS_ACTIVITIES = proxyActivities<DubbingActivities>({
  startToCloseTimeout: '15m',
  retry: { maximumAttempts: 3, initialInterval: '5s', backoffCoefficient: 1.5,
           nonRetryableErrorTypes: ['VoiceNotFoundError'] }
});

// --- Workflow Implementation ---

export async function DubbingWorkflow(input: DubbingWorkflowInput): Promise<void> {
  const state: DubbingWorkflowState = {
    currentStep: 'extract_audio',
    stepProgress: initStepProgress(),
    estimatedCompletionMs: Date.now() + 8 * 60_000,
    artifacts: {}
  };

  let cancelled = false;
  let paused    = false;

  setHandler(cancelSignal, () => { cancelled = true; });
  setHandler(pauseSignal,  () => { paused = true; });
  setHandler(resumeSignal, () => { paused = false; });
  setHandler(statusQuery,  () => ({ ...state }));
  setHandler(progressQuery, () => computeProgress(state));

  // Helper: advance step with saga compensation list
  const completedSteps: PipelineStep[] = [];
  const artifacts = state.artifacts;

  async function runStep<T>(
    step: PipelineStep,
    fn: () => Promise<T>
  ): Promise<T> {
    if (cancelled) throw new Error('WorkflowCancelled');
    await condition(() => !paused);
    state.currentStep = step;
    state.stepProgress[step] = 'running';
    try {
      const result = await fn();
      state.stepProgress[step] = 'completed';
      completedSteps.push(step);
      return result;
    } catch (err) {
      state.stepProgress[step] = 'failed';
      state.error = (err as Error).message;
      // Saga: compensate in reverse
      await compensate(completedSteps, artifacts, input.jobId);
      throw err;
    }
  }

  try {
    // Step 1 – Extract Audio
    const audioKey = await runStep('extract_audio', () =>
      HEAVY_ACTIVITIES.extractAudio({ jobId: input.jobId, sourceS3Key: input.sourceS3Key })
    );
    artifacts['extract_audio'] = audioKey;

    // Step 2 – STT
    const transcript = await runStep('stt', () =>
      HEAVY_ACTIVITIES.speechToText({
        jobId: input.jobId, audioS3Key: audioKey,
        sourceLang: input.sourceLang, diarize: true
      })
    );
    artifacts['stt'] = transcript.transcriptS3Key;

    // Step 3 – Translate
    const translation = await runStep('translate', () =>
      HEAVY_ACTIVITIES.translateTranscript({
        jobId: input.jobId, transcriptS3Key: transcript.transcriptS3Key,
        sourceLang: input.sourceLang, targetLang: input.targetLang
      })
    );
    artifacts['translate'] = translation.translationS3Key;

    // Steps 4a + 4b — Parallel
    const [voiceMap, subtitleKeys] = await runStep('voice_match', () =>
      Promise.all([
        FAST_ACTIVITIES.matchVoices({
          jobId: input.jobId, transcriptS3Key: transcript.transcriptS3Key,
          targetLang: input.targetLang, strategy: input.voiceMatchStrategy
        }),
        FAST_ACTIVITIES.generateSubtitles({
          jobId: input.jobId, translationS3Key: translation.translationS3Key,
          formats: input.outputFormats.filter(f => f === 'srt' || f === 'vtt') as any
        })
      ])
    );
    artifacts['voice_match']   = JSON.stringify(voiceMap);
    artifacts['subtitle_gen']  = JSON.stringify(subtitleKeys);

    // Step 5 – TTS Synthesis (per segment, parallel fan-out inside activity)
    const ttsAudioKey = await runStep('tts_synthesis', () =>
      TTS_ACTIVITIES.synthesizeSegments({
        jobId: input.jobId, translationS3Key: translation.translationS3Key,
        voiceMap, targetLang: input.targetLang
      })
    );
    artifacts['tts_synthesis'] = ttsAudioKey;

    // Step 6 – Forced Alignment
    const alignedKey = await runStep('forced_alignment', () =>
      HEAVY_ACTIVITIES.forcedAlignment({
        jobId: input.jobId, ttsAudioS3Key: ttsAudioKey,
        translationS3Key: translation.translationS3Key, targetLang: input.targetLang
      })
    );
    artifacts['forced_alignment'] = alignedKey;

    // Step 7 – Audio Mix
    const mixedAudioKey = await runStep('audio_mix', () =>
      HEAVY_ACTIVITIES.mixAudio({
        jobId: input.jobId, originalAudioS3Key: audioKey,
        dubbedAudioS3Key: alignedKey, backgroundRetainLevel: 0.15
      })
    );
    artifacts['audio_mix'] = mixedAudioKey;

    // Step 8 – Video Re-mux (skip if audio-only input)
    const hasVideo = input.sourceS3Key.match(/\.(mp4|mov)$/i);
    let finalVideoKey: string;
    if (hasVideo) {
      finalVideoKey = await runStep('video_remux', () =>
        HEAVY_ACTIVITIES.remuxVideo({
          jobId: input.jobId, originalVideoS3Key: input.sourceS3Key,
          mixedAudioS3Key: mixedAudioKey, subtitleS3Keys: subtitleKeys
        })
      );
    } else {
      finalVideoKey = mixedAudioKey;
      state.stepProgress['video_remux'] = 'skipped';
    }
    artifacts['video_remux'] = finalVideoKey;

    // Step 9 – Deliver
    await runStep('deliver', () =>
      FAST_ACTIVITIES.deliverArtifacts({
        jobId: input.jobId, finalS3Key: finalVideoKey,
        subtitleKeys, callbackUrl: input.callbackUrl,
        userId: input.userId, orgId: input.orgId
      })
    );

    await FAST_ACTIVITIES.emitMeteringEvent({
      jobId: input.jobId, userId: input.userId, orgId: input.orgId,
      sourceDurationSeconds: transcript.durationSeconds,
      targetLang: input.targetLang
    });

  } catch (err) {
    if (!isCancellation(err)) {
      await FAST_ACTIVITIES.markJobFailed({
        jobId: input.jobId, error: (err as Error).message
      });
    }
    throw err;
  }
}

// --- Compensation (Saga) ---
async function compensate(
  steps: PipelineStep[],
  artifacts: Record<string, string>,
  jobId: string
): Promise<void> {
  const compensationActivities = proxyActivities<DubbingActivities>({
    startToCloseTimeout: '2m', retry: { maximumAttempts: 2 }
  });
  for (const step of [...steps].reverse()) {
    const key = artifacts[step];
    if (key) {
      await compensationActivities.cleanupArtifact({ jobId, s3Key: key });
    }
  }
}
```

### 3.2 Retry Policies Per Step

| Step | Timeout | Max Retries | Retry Interval | Non-Retryable Errors |
|------|---------|-------------|----------------|----------------------|
| extract_audio | 30 min | 2 | 10 s (×2) | UnsupportedFormatError |
| stt | 30 min | 2 | 10 s (×2) | ValidationError |
| translate | 15 min | 3 | 5 s (×1.5) | — |
| voice_match | 5 min | 3 | 2 s (×2) | VoiceNotFoundError |
| subtitle_gen | 5 min | 3 | 2 s (×2) | — |
| tts_synthesis | 15 min | 3 | 5 s (×1.5) | VoiceNotFoundError |
| forced_alignment | 30 min | 2 | 10 s (×2) | — |
| audio_mix | 30 min | 2 | 10 s (×2) | — |
| video_remux | 30 min | 2 | 10 s (×2) | UnsupportedFormatError |
| deliver | 5 min | 3 | 2 s (×2) | — |

---

## 4. Step Details

### Step 1 — Extract Audio

**Purpose:** Demux audio track from video container or validate audio-only input.

```
Input:  { sourceS3Key: string }
Output: { audioS3Key: string, durationSeconds: number, channels: number, sampleRate: number }
```

**Implementation:**
```bash
# FFmpeg command executed by ECS Fargate task
ffmpeg -i input.mp4 \
  -vn \                        # drop video stream
  -acodec pcm_s16le \          # 16-bit PCM for STT accuracy
  -ar 16000 \                  # 16 kHz (Whisper requirement)
  -ac 1 \                      # mono
  output_audio.wav
```

**Error Handling:**
- `exit code 1`: Invalid container → `UnsupportedFormatError` (non-retryable)
- `exit code 69 (ENOSPC)`: Disk full on ECS volume → retry with larger ephemeral storage
- Duration > 4 hours → `DurationLimitError` (non-retryable)

---

### Step 2 — Speech-to-Text (STT)

**Purpose:** Transcribe audio to text with speaker diarization and word-level timestamps.

```
Input:  { audioS3Key, sourceLang, diarize: boolean }
Output: { transcriptS3Key, segments: Segment[], durationSeconds, speakerCount }

Segment {
  id: string
  speakerId: string        // "SPEAKER_00", "SPEAKER_01"
  startMs: number
  endMs: number
  text: string
  confidence: number       // 0.0 - 1.0
  wordTimings: WordTiming[]
}
```

**Engine Selection:**
```typescript
function selectSTTEngine(lang: string, durationSec: number): STTEngine {
  if (WHISPER_SUPPORTED_LANGS.includes(lang) && durationSec < 3600) {
    return 'whisper-large-v3';
  }
  return 'azure-speech-batch'; // fallback for long-form / exotic languages
}
```

**Error Handling:**
- Confidence < 0.60 on > 20% of segments → emit `low_confidence_warning` event, flag transcript
- Diarization failure → fall back to single-speaker mode, mark `diarization_skipped: true`

---

### Step 3 — Translate

**Purpose:** Translate transcript segments preserving speaker identity, timing metadata, and register.

```
Input:  { transcriptS3Key, sourceLang, targetLang }
Output: { translationS3Key, bleuScore, segmentCount }
```

**Translation Strategy:**
```typescript
async function translateSegments(segments: Segment[], opts: TranslateOpts) {
  // 1. Batch into groups of 50 to stay within API limits
  const batches = chunk(segments, 50);
  const results = await Promise.all(batches.map(async (batch) => {
    // 2. Primary: DeepL (fast, high BLEU)
    try {
      return await deeplClient.translateBatch(batch, opts);
    } catch {
      // 3. Fallback: GPT-4o with dubbing system prompt
      return await openaiClient.translateBatch(batch, {
        ...opts,
        systemPrompt: DUBBING_TRANSLATE_PROMPT  // context-aware, preserves idioms
      });
    }
  }));
  // 4. Quality gate: compute BLEU vs back-translation sample
  const bleu = await computeBleuSample(segments, results);
  if (bleu < 0.72) await emitQualityWarning(opts.jobId, bleu);
  return results.flat();
}
```

**Timing Adjustment:** Translated segments often have different durations. Each segment records `targetDurationEstimateSec` computed from target character count × language speech rate table.

---

### Step 4a — Voice Matching

**Purpose:** Map source speakers to appropriate target-language voices preserving acoustic characteristics.

> Detailed in [Section 6: Voice Matching](#6-voice-matching)

---

### Step 4b — Subtitle Generation

**Purpose:** Generate SRT / VTT subtitle files from translated transcript.

```
Input:  { translationS3Key, formats: ['srt','vtt'] }
Output: { srtS3Key?: string, vttS3Key?: string }
```

**SRT Format Generation:**
```typescript
function generateSRT(segments: TranslatedSegment[]): string {
  return segments.map((seg, idx) => [
    `${idx + 1}`,
    `${msToSRTTime(seg.startMs)} --> ${msToSRTTime(seg.endMs)}`,
    seg.translatedText,
    ''
  ].join('\n')).join('\n');
}

function msToSRTTime(ms: number): string {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1_000);
  const ms_ = ms % 1_000;
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms_,3)}`;
}
```

---

### Step 5 — TTS Synthesis

**Purpose:** Synthesize each translated segment using assigned target voice, producing per-segment audio files, then concatenate.

```
Input:  { translationS3Key, voiceMap: VoiceMap, targetLang }
Output: { ttsAudioS3Key, segmentAudioKeys: string[] }
```

**Fan-out Pattern:**
```typescript
// Parallel synthesis of all segments (up to 20 concurrent)
async function synthesizeSegments(segments: TranslatedSegment[], voiceMap: VoiceMap) {
  const CONCURRENCY = 20;
  const results: SegmentAudio[] = [];
  for (const batch of chunk(segments, CONCURRENCY)) {
    const batchResults = await Promise.all(
      batch.map(seg => sawtTTSClient.synthesize({
        text: seg.translatedText,
        voiceId: voiceMap[seg.speakerId],
        lang: seg.targetLang,
        targetDurationMs: seg.targetDurationEstimateMs,  // time-stretching hint
        outputFormat: 'wav_16khz_16bit_mono'
      }))
    );
    results.push(...batchResults);
  }
  return await stitchSegments(results);
}
```

**Time-Stretching:** If synthesized segment duration deviates > 15% from target window, apply `sox tempo` to fit:
```bash
sox segment.wav stretched.wav tempo -s 1.12   # 12% speed-up
```

---

### Step 6 — Forced Alignment

**Purpose:** Align synthesized TTS audio to source timing using phoneme-level forced alignment, ensuring lip-sync accuracy.

```
Input:  { ttsAudioS3Key, translationS3Key, targetLang }
Output: { alignedAudioS3Key, alignmentMetadata: AlignmentResult }
```

**WhisperX Forced Alignment:**
```python
import whisperx

def forced_align(audio_path: str, transcript: list[dict], lang: str) -> AlignResult:
    model_a, metadata = whisperx.load_align_model(language_code=lang, device="cuda")
    result = whisperx.align(
        transcript,        # [{text, start, end}]
        model_a,
        metadata,
        audio_path,
        device="cuda",
        return_char_alignments=False
    )
    return result  # word-level start/end timestamps
```

**Post-Alignment:** Segments with alignment confidence < 0.5 are flagged; audio is shifted using `ffmpeg adelay` to best-match source timing.

---

### Step 7 — Audio Mix

**Purpose:** Blend dubbed audio with optional background music/ambient track from original at reduced level.

```
Input:  { originalAudioS3Key, dubbedAudioS3Key, backgroundRetainLevel: 0.15 }
Output: { mixedAudioS3Key }
```

**FFmpeg Mix Command:**
```bash
ffmpeg \
  -i dubbed_audio.wav \          # primary: dubbed speech (full volume)
  -i original_audio.wav \        # secondary: background/ambient
  -filter_complex "
    [1:a]volume=0.15[bg];        # retain 15% of original (music/ambience)
    [0:a][bg]amix=inputs=2:duration=first:dropout_transition=2[out];
    [out]loudnorm=I=-16:TP=-1.5:LRA=11[final]
  " \
  -map "[final]" \
  -acodec aac -b:a 192k \
  mixed_output.m4a
```

---

### Step 8 — Video Re-mux

**Purpose:** Replace original audio with dubbed mix, embed subtitle tracks.

> Detailed in [Section 5: Video Processing](#5-video-processing)

---

### Step 9 — Deliver

**Purpose:** Upload final artifacts to customer S3 bucket / CDN, notify client.

```
Input:  { jobId, finalS3Key, subtitleKeys, callbackUrl?, userId, orgId }
Output: { deliveryUrls: Record<string, string>, expiresAt: ISO8601 }
```

**Delivery:**
```typescript
async function deliverArtifacts(input: DeliverInput) {
  // 1. Copy to customer-facing CDN bucket
  const publicKey = `outputs/${input.orgId}/${input.jobId}/dubbed_video.mp4`;
  await s3.copyObject({ from: input.finalS3Key, to: `cdn/${publicKey}` });

  // 2. Generate presigned URL (7 day TTL)
  const url = await s3.getSignedUrl('getObject', {
    Bucket: CDN_BUCKET, Key: publicKey, Expires: 7 * 86400
  });

  // 3. Notify client via webhook
  if (input.callbackUrl) {
    await httpPost(input.callbackUrl, {
      jobId: input.jobId, status: 'completed',
      urls: { video: url, ...subtitleUrls }
    });
  }

  // 4. Update job record
  await db.jobs.update({ jobId: input.jobId, status: 'completed', outputUrl: url });
}
```

---

## 5. Video Processing

### 5.1 Audio Extraction (Step 1)

See Step 1 above. The FFmpeg command normalizes to 16 kHz mono WAV for universal STT compatibility.

### 5.2 Video Re-mux (Step 8)

```bash
# Replace audio track, embed soft subtitles (selectable), hard subtitles optional
ffmpeg \
  -i original_video.mp4 \         # video stream (no re-encode)
  -i mixed_audio.m4a \            # new audio track
  -i subtitles_en.srt \           # subtitle track 1 (target lang)
  -map 0:v:0 \                    # copy video
  -map 1:a:0 \                    # new audio
  -map 2 \                        # subtitle track
  -c:v copy \                     # no re-encode (preserves quality, fast)
  -c:a aac -b:a 192k \
  -c:s mov_text \                 # MP4 subtitle container
  -metadata:s:a:0 language=${targetLangISO639} \
  -metadata:s:s:0 language=${targetLangISO639} \
  -movflags +faststart \          # web-optimized (moov atom first)
  output_dubbed.mp4
```

### 5.3 Subtitle Formats

| Format | Use Case | Encoding |
|--------|----------|----------|
| SRT | Universal, email/download | UTF-8, CRLF line endings |
| VTT | HTML5 `<track>` element | UTF-8, includes WEBVTT header |
| Embedded (mov_text) | In-container, selectable in player | MP4 soft subtitles |
| Burned-in | Accessibility hard requirement | FFmpeg `subtitles` filter, re-encode |

**Burned-in subtitles** (optional, requested via `burn_subtitles: true`):
```bash
ffmpeg -i video.mp4 \
  -vf "subtitles=subtitles.srt:force_style='FontName=Noto Sans,FontSize=24'" \
  -c:v libx264 -crf 18 \   # must re-encode video
  output_burned.mp4
```

---

## 6. Voice Matching

### 6.1 Architecture

```mermaid
flowchart LR
    A[Source Audio\nSegments] --> B[Speaker Diarization\npyannote.audio]
    B --> C[Per-Speaker\nAudio Clip 10-30s]
    C --> D[Speaker Embedding\nResemblyer / ECAPA-TDNN]
    D --> E[(Voice Embedding\nIndex - Pinecone)]
    E --> F{Strategy}
    F -->|auto| G[Cosine Similarity\nSearch in target-lang voices]
    F -->|clone| H[Voice Clone API\nSawt Voice Cloning Service]
    F -->|manual| I[Use Client-Provided\nvoice_id mapping]
    G --> J[VoiceMap\nspeakerId -> voiceId]
    H --> J
    I --> J
```

### 6.2 Embedding & Similarity

```python
# Speaker embedding extraction
from resemblyzer import VoiceEncoder, preprocess_wav
import numpy as np

encoder = VoiceEncoder(device='cuda')

def extract_speaker_embedding(audio_segment_path: str) -> np.ndarray:
    wav = preprocess_wav(audio_segment_path)
    embedding = encoder.embed_utterance(wav)   # 256-dim L2-normalized vector
    return embedding

def find_best_voice_match(
    source_embedding: np.ndarray,
    target_lang: str,
    top_k: int = 5
) -> list[VoiceMatch]:
    # Query Pinecone index filtered by target language
    results = pinecone_index.query(
        vector=source_embedding.tolist(),
        top_k=top_k,
        filter={"language": target_lang, "available": True},
        include_metadata=True
    )
    return [
        VoiceMatch(
            voiceId=r.id,
            similarity=r.score,            # cosine similarity 0-1
            voiceName=r.metadata['name'],
            gender=r.metadata['gender']
        )
        for r in results.matches
    ]
```

### 6.3 Voice Clone Path

When `strategy = 'clone'`, the source speaker audio (minimum 30 seconds) is forwarded to the Sawt Voice Cloning Service (see `voice-cloning-service-lld.md`). A temporary clone voice ID is provisioned, used for this job, and marked for deletion 48 hours after job completion (unless explicitly saved by user).

### 6.4 Voice Map Schema

```typescript
interface VoiceMap {
  [speakerId: string]: {    // e.g. "SPEAKER_00"
    voiceId: string;
    voiceName: string;
    strategy: 'auto' | 'clone' | 'manual';
    similarity?: number;    // for auto strategy
    cloneJobId?: string;    // for clone strategy
  }
}
```

---

## 7. Progress Tracking

### 7.1 Step Weights (for % calculation)

| Step | Weight | Cumulative % |
|------|--------|--------------|
| extract_audio | 5% | 5% |
| stt | 20% | 25% |
| translate | 10% | 35% |
| voice_match | 5% | 38% |
| subtitle_gen | 2% | 40% |
| tts_synthesis | 25% | 65% |
| forced_alignment | 15% | 80% |
| audio_mix | 10% | 90% |
| video_remux | 7% | 97% |
| deliver | 3% | 100% |

### 7.2 Progress Computation

```typescript
function computeProgress(state: DubbingWorkflowState): number {
  const WEIGHTS: Record<PipelineStep, number> = {
    extract_audio: 5, stt: 20, translate: 10,
    voice_match: 5, subtitle_gen: 2, tts_synthesis: 25,
    forced_alignment: 15, audio_mix: 10, video_remux: 7, deliver: 3
  };
  return Object.entries(WEIGHTS).reduce((acc, [step, weight]) => {
    const status = state.stepProgress[step as PipelineStep];
    if (status === 'completed' || status === 'skipped') return acc + weight;
    if (status === 'running') return acc + weight * 0.5; // half credit
    return acc;
  }, 0);
}
```

### 7.3 ETA Calculation

```typescript
// Stored in job record: per-step median duration from historical data
const STEP_MEDIAN_SECONDS: Record<PipelineStep, number> = {
  extract_audio: 15, stt: 120, translate: 30,
  voice_match: 20, subtitle_gen: 5, tts_synthesis: 180,
  forced_alignment: 90, audio_mix: 45, video_remux: 30, deliver: 10
};

function estimateETA(state: DubbingWorkflowState, sourceDurationSec: number): Date {
  const scale = sourceDurationSec / 300;  // normalize to 5-min baseline
  const remainingSteps = getIncompleteSteps(state);
  const remainingSec = remainingSteps.reduce(
    (sum, step) => sum + STEP_MEDIAN_SECONDS[step] * scale, 0
  );
  return new Date(Date.now() + remainingSec * 1000);
}
```

### 7.4 Job Status API

```typescript
// GET /v1/dub/{jobId}/status response
interface JobStatusResponse {
  jobId: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progressPercent: number;         // 0-100
  currentStep: PipelineStep | null;
  stepStatuses: Record<PipelineStep, StepStatus>;
  estimatedCompletionAt: string;   // ISO8601
  startedAt: string;
  completedAt?: string;
  errorMessage?: string;
  artifacts?: {                    // present when status='completed'
    videoUrl?: string;
    audioUrl?: string;
    srtUrl?: string;
    vttUrl?: string;
    expiresAt: string;
  };
}
```

---

## 8. API Endpoints

### 8.1 Endpoint Summary

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| POST | `/v1/dub` | Start dubbing job | API Key |
| GET | `/v1/dub/\{jobId\}` | Get job details + status | API Key |
| GET | `/v1/dub/\{jobId\}/status` | Lightweight status poll | API Key |
| DELETE | `/v1/dub/\{jobId\}` | Cancel in-progress job | API Key |
| GET | `/v1/dub` | List jobs (paginated) | API Key |
| GET | `/v1/dub/\{jobId\}/artifacts` | Get download URLs | API Key |

### 8.2 Start Dubbing Job

```http
POST /v1/dub
Content-Type: multipart/form-data
Authorization: Bearer {api_key}

--boundary
Content-Disposition: form-data; name="file"; filename="presentation.mp4"
Content-Type: video/mp4
[binary data]
--boundary
Content-Disposition: form-data; name="config"
Content-Type: application/json

{
  "source_lang": "en",
  "target_lang": "ar",
  "voice_match_strategy": "auto",      // "auto" | "clone" | "manual"
  "voice_map": null,                   // required if strategy="manual"
  "output_formats": ["mp4", "srt"],
  "burn_subtitles": false,
  "background_retain_level": 0.15,     // 0.0 - 1.0
  "callback_url": "https://app.example.com/webhooks/sawt",
  "metadata": { "project": "Q1 Promo" }
}
--boundary--
```

**Response `202 Accepted`:**
```json
{
  "job_id": "job_01HX7YZ...",
  "status": "queued",
  "estimated_duration_seconds": 480,
  "credits_required": 120,
  "created_at": "2026-03-12T10:00:00Z"
}
```

### 8.3 Cancel Job

```http
DELETE /v1/dub/{jobId}
Authorization: Bearer {api_key}
```

Sends `cancelSignal` to the Temporal workflow. Triggers saga compensation to clean up partial S3 artifacts. Credits for completed steps are consumed; pending steps are refunded.

**Response `200 OK`:**
```json
{
  "job_id": "job_01HX7YZ...",
  "status": "cancelling",
  "credits_refunded": 45
}
```

### 8.4 List Jobs

```http
GET /v1/dub?status=running&limit=20&cursor=eyJpZCI6...
Authorization: Bearer {api_key}
```

**Response `200 OK`:**
```json
{
  "jobs": [{ "job_id": "...", "status": "running", "progress_percent": 52, ... }],
  "next_cursor": "eyJpZCI6...",
  "total_count": 47
}
```

---

## 9. Supported Formats

### 9.1 Input Formats

| Format | Container | Audio Codec | Video Codec | Max Duration | Max Size |
|--------|-----------|-------------|-------------|--------------|----------|
| MP4 | MPEG-4 | AAC, MP3 | H.264, H.265 | 4 hours | 5 GB |
| MOV | QuickTime | AAC, PCM | H.264, ProRes | 4 hours | 5 GB |
| WAV | PCM | PCM 16/24-bit | N/A | 4 hours | 2 GB |
| MP3 | MPEG | MP3 | N/A | 4 hours | 500 MB |
| M4A | MPEG-4 Audio | AAC | N/A | 4 hours | 500 MB |
| WebM | WebM | Opus, Vorbis | VP8, VP9 | 4 hours | 3 GB |

### 9.2 Output Formats

| Format | Description | Includes |
|--------|-------------|---------|
| MP4 | Dubbed video (default) | Replaced audio + soft subs |
| M4A | Audio-only dubbed output | Dubbed audio track only |
| WAV | Uncompressed dubbed audio | For post-production use |
| SRT | SubRip subtitle file | Target-lang transcript |
| VTT | WebVTT subtitle file | Target-lang transcript, web-ready |

### 9.3 Language Support

Source/target language pairs follow the intersection of Whisper language support (99 languages) and DeepL/GPT-4o translation coverage. Right-to-left languages (Arabic, Hebrew, Persian, Urdu) are fully supported; RTL metadata is embedded in VTT files.

---

## 10. Metering

### 10.1 Credit Calculation

```
Credits = ceil(source_audio_minutes) × base_rate × complexity_multiplier × language_multiplier
```

| Component | Value |
|-----------|-------|
| Base rate | 15 credits / minute |
| Clone strategy multiplier | ×2.0 |
| Auto/manual strategy multiplier | ×1.0 |
| Rare language pair multiplier (< 50 pairs) | ×1.5 |
| Common language pair (top 20 pairs) | ×1.0 |
| Subtitle-only output (no video) | ×0.5 |
| `burn_subtitles: true` | +2 credits / minute |

**Example:** 10-minute MP4, English→Arabic, auto voice match, MP4 + SRT output:
```
Credits = ceil(10) × 15 × 1.0 × 1.0 = 150 credits
```

### 10.2 Upfront Reservation

Credits are **reserved** (not consumed) when a job is created. The reserved amount = estimated credits based on input file duration. Final consumption is adjusted after Step 2 (STT) confirms actual audio duration. Reservation is released for unused credits on job completion or cancellation.

```typescript
async function reserveCredits(userId: string, estimatedCredits: number, jobId: string) {
  const luaScript = `
    local balance = redis.call('GET', KEYS[1])
    if tonumber(balance) < tonumber(ARGV[1]) then return -1 end
    redis.call('DECRBY', KEYS[1], ARGV[1])
    redis.call('SET', KEYS[2], ARGV[1])   -- store reservation
    return tonumber(balance) - tonumber(ARGV[1])
  `;
  const result = await redis.eval(luaScript, 2,
    `credits:balance:${userId}`,
    `credits:reserved:${jobId}`,
    estimatedCredits
  );
  if (result === -1) throw new InsufficientCreditsError();
}
```

### 10.3 Metering Event

Emitted by the `deliver` activity on successful job completion:

```json
{
  "event_type": "dubbing.job.completed",
  "job_id": "job_01HX7YZ...",
  "user_id": "usr_...",
  "org_id": "org_...",
  "source_duration_seconds": 612,
  "source_lang": "en",
  "target_lang": "ar",
  "voice_match_strategy": "auto",
  "credits_consumed": 165,
  "pipeline_steps_completed": 9,
  "timestamp": "2026-03-12T10:08:34Z"
}
```

---

## 11. Error Recovery

### 11.1 Per-Step Failure Behavior

| Step | Retryable? | Partial Result | Recovery Strategy |
|------|------------|----------------|-------------------|
| extract_audio | Yes (transient) | None | Retry from scratch |
| stt | Yes | None | Retry full audio |
| translate | Yes | Partial batch | Retry failed batches only |
| voice_match | Yes | None | Retry; fallback to generic voice |
| subtitle_gen | Yes | None | Retry |
| tts_synthesis | Yes | Partial segments | Retry failed segments only, reuse successful |
| forced_alignment | Yes | None | Retry; skip alignment if 3rd attempt fails (flag output) |
| audio_mix | Yes | None | Retry |
| video_remux | Yes | None | Retry |
| deliver | Yes | None | Retry upload; idempotent (overwrite) |

### 11.2 Saga Compensation

On unrecoverable workflow failure, the saga compensator runs in reverse step order:

```typescript
// Compensation actions per step
const COMPENSATION_MAP: Record<PipelineStep, CompensationFn> = {
  extract_audio:     (a) => s3.deleteObject(a['extract_audio']),
  stt:               (a) => s3.deleteObject(a['stt']),
  translate:         (a) => s3.deleteObject(a['translate']),
  voice_match:       (a) => maybeDeleteCloneVoice(a['voice_match']),
  subtitle_gen:      (a) => s3.deleteObject(a['subtitle_gen']),
  tts_synthesis:     (a) => s3.deleteObjects(parseSegmentKeys(a['tts_synthesis'])),
  forced_alignment:  (a) => s3.deleteObject(a['forced_alignment']),
  audio_mix:         (a) => s3.deleteObject(a['audio_mix']),
  video_remux:       (a) => s3.deleteObject(a['video_remux']),
  deliver:           (a) => s3.deletePublicObject(a['deliver'])
};
```

### 11.3 Partial Result Handling

If a job is cancelled after `video_remux` completes but before `deliver`, the customer receives:
- A 24-hour emergency presigned URL to the re-muxed output (best-effort)
- A partial credit refund for the `deliver` step only
- Job status set to `partial_delivery`

### 11.4 Quality Flags

Jobs may complete with quality warnings embedded in the response:

```json
{
  "quality_flags": [
    { "code": "LOW_STT_CONFIDENCE", "detail": "12% of segments below 0.6 confidence" },
    { "code": "ALIGNMENT_DEGRADED", "detail": "3 segments required manual shift" },
    { "code": "TTS_TIME_STRETCHED", "detail": "Average stretch ratio 1.18x" }
  ]
}
```

---

## 12. Database Schema

### 12.1 `dubbing_jobs`

```sql
CREATE TABLE dubbing_jobs (
  id                    VARCHAR(26) PRIMARY KEY,  -- ULID
  org_id                VARCHAR(26) NOT NULL REFERENCES organizations(id),
  user_id               VARCHAR(26) NOT NULL,
  status                VARCHAR(20) NOT NULL DEFAULT 'queued',
    -- queued | running | completed | failed | cancelled | partial_delivery
  source_lang           CHAR(2) NOT NULL,
  target_lang           CHAR(2) NOT NULL,
  source_s3_key         VARCHAR(512) NOT NULL,
  source_duration_sec   DECIMAL(10,2),
  voice_match_strategy  VARCHAR(20) NOT NULL DEFAULT 'auto',
  output_formats        VARCHAR[] NOT NULL,
  burn_subtitles        BOOLEAN DEFAULT FALSE,
  background_retain     DECIMAL(3,2) DEFAULT 0.15,
  callback_url          VARCHAR(2048),
  temporal_workflow_id  VARCHAR(256) UNIQUE,
  temporal_run_id       VARCHAR(256),
  credits_reserved      INTEGER NOT NULL DEFAULT 0,
  credits_consumed      INTEGER,
  quality_flags         JSONB DEFAULT '[]',
  step_statuses         JSONB NOT NULL DEFAULT '{}',
  progress_percent      SMALLINT DEFAULT 0,
  output_artifacts      JSONB DEFAULT '{}',
  error_message         TEXT,
  metadata              JSONB DEFAULT '{}',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at            TIMESTAMPTZ,
  completed_at          TIMESTAMPTZ,
  expires_at            TIMESTAMPTZ  -- artifact expiry
);

CREATE INDEX idx_dubbing_jobs_org_status  ON dubbing_jobs(org_id, status);
CREATE INDEX idx_dubbing_jobs_user        ON dubbing_jobs(user_id);
CREATE INDEX idx_dubbing_jobs_created_at  ON dubbing_jobs(created_at DESC);
```

### 12.2 `dubbing_job_artifacts`

```sql
CREATE TABLE dubbing_job_artifacts (
  id         VARCHAR(26) PRIMARY KEY,
  job_id     VARCHAR(26) NOT NULL REFERENCES dubbing_jobs(id) ON DELETE CASCADE,
  step       VARCHAR(50) NOT NULL,
  s3_key     VARCHAR(512) NOT NULL,
  s3_bucket  VARCHAR(63) NOT NULL,
  file_type  VARCHAR(20),        -- 'wav','mp4','json','srt','vtt'
  size_bytes BIGINT,
  is_public  BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_job_artifacts_job ON dubbing_job_artifacts(job_id);
```

---

*End of Dubbing Pipeline LLD*
