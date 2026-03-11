---
sidebar_position: 2
title: "Performance Benchmarks"
---

# Performance Benchmarks — Sawt AI Arabic Voice Platform

**Version:** 1.0  
**Last Updated:** 2026-03-12  
**Owner:** Platform Engineering / SRE  
**Scope:** All latency-sensitive services — TTS, STT, Agent Engine, Meeting Service, Platform API

---

## Table of Contents

1. [SLI Targets](#1-sli-targets)
2. [Benchmark Methodology](#2-benchmark-methodology)
3. [Load Profiles](#3-load-profiles)
4. [TTS Service Benchmarks](#4-tts-service-benchmarks)
5. [STT Service Benchmarks](#5-stt-service-benchmarks)
6. [Agent Engine Benchmarks](#6-agent-engine-benchmarks)
7. [Meeting Service Benchmarks](#7-meeting-service-benchmarks)
8. [GPU Inference Benchmarks](#8-gpu-inference-benchmarks)
9. [Database & Cache Benchmarks](#9-database--cache-benchmarks)
10. [Acceptance Criteria & Enforcement](#10-acceptance-criteria--enforcement)

---

## 1. SLI Targets

These are the binding Service Level Indicators (SLIs) for Sawt AI. Breaching these triggers alerts and potentially blocks deployments.

### 1.1 Primary SLI Table

| Service | Metric | p50 Target | p95 Target | p99 Target | Measurement Window |
|---------|--------|-----------|-----------|-----------|-------------------|
| **TTS API** | Time to First Byte (TTFB) | <80ms | <200ms | <500ms | 5-minute rolling |
| **TTS API** | Full synthesis latency (500 chars) | <800ms | <2,000ms | <4,000ms | 5-minute rolling |
| **TTS API** | Full synthesis latency (2,000 chars) | <2,500ms | <5,000ms | <8,000ms | 5-minute rolling |
| **STT API** | Transcription latency per minute of audio | <1,200ms | <3,000ms | <5,000ms | 5-minute rolling |
| **STT WS** | Real-time streaming word latency | <250ms | <500ms | <800ms | Per-session |
| **Platform API** | P99 availability | — | — | >99.9% | 30-day rolling |
| **Platform API** | Generic endpoint latency | <50ms | <200ms | <500ms | 5-minute rolling |
| **Agent Engine** | Turn-around latency (user input → first audio byte) | <250ms | <500ms | <900ms | Per-turn |
| **Agent Engine** | WebSocket connection setup | <100ms | <300ms | <600ms | Per-connection |
| **Meeting Service** | Room creation latency | <100ms | <250ms | <500ms | 5-minute rolling |
| **Meeting Service** | Participant join latency | <150ms | <300ms | <600ms | Per-join |
| **Meeting Service** | Audio end-to-end latency | <100ms | <300ms | <500ms | Per-session |

### 1.2 Availability SLOs

| Service | Availability Target | Error Budget (30d) | Measurement |
|---------|--------------------|--------------------|-------------|
| Platform API | 99.9% | 43.2 min/month | Uptime Robot + internal |
| TTS Service | 99.5% | 3.6 hrs/month | Synthetic probes every 30s |
| STT Service | 99.5% | 3.6 hrs/month | Synthetic probes every 30s |
| Agent Engine | 99.0% | 7.2 hrs/month | Synthetic probes every 60s |
| Meeting Service | 99.0% | 7.2 hrs/month | Synthetic probes every 60s |

### 1.3 Throughput Targets (at Peak Load)

| Service | Target Throughput |
|---------|-----------------|
| TTS | 10,000 synthesis requests/minute |
| STT | 5,000 transcription minutes/minute (real-time factor 1:60) |
| Agent Engine | 500 concurrent active conversations |
| Meeting Service | 100 concurrent active rooms (10 participants each) |
| Platform API | 50,000 API requests/minute |

---

## 2. Benchmark Methodology

### 2.1 Tooling Stack

| Tool | Purpose |
|------|---------|
| **k6** | HTTP/WebSocket/gRPC load generation |
| **k6-operator** | Distributed k6 execution on EKS |
| **Grafana** | Real-time benchmark dashboards |
| **InfluxDB** | k6 metric storage |
| **Prometheus** | Service-internal metrics during benchmarks |
| **Jaeger** | Distributed tracing for latency decomposition |
| **Custom audio streaming harness** | Python-based tool for audio bitstream benchmarking |

### 2.2 Benchmark Execution Environment

All benchmarks run in the **`perf`** environment — an EKS cluster with identical node types and configuration to production, but isolated. Benchmark results are only valid when:

- No other load is running on the `perf` cluster
- Model versions match the target production release
- Database pre-populated with representative data (100K voices, 1M past jobs)
- CDN cache is cold (TTL purged before streaming benchmarks)

### 2.3 Metric Collection

```
k6 VUs → Service Under Test
    ↓                ↓
InfluxDB ←── k6 metrics   Prometheus ← service metrics
    ↓                              ↓
    └───────────── Grafana Dashboard ──────────────┘
                        ↓
               Automated Report (PDF)
               stored in S3 + linked in PR
```

### 2.4 Percentile Reporting Standard

All latency benchmarks report: p50, p75, p90, p95, p99, p99.9, max.  
SLI gates use **p95** as the primary gate.  
p99 is reported but only blocks deployment if >2× the p95 target.

### 2.5 Audio Streaming Benchmark Harness

TTS streaming benchmarks require custom tooling since k6 cannot natively measure audio chunk arrival:

```python
# perf/tools/audio_stream_bench.py
async def measure_ttfb(client: SawtClient, text: str, voice_id: str) -> float:
    start = time.perf_counter()
    first_chunk = True
    ttfb_ms = None
    async for chunk in client.tts.stream(text=text, voice_id=voice_id):
        if first_chunk:
            ttfb_ms = (time.perf_counter() - start) * 1000
            first_chunk = False
    return ttfb_ms
```

This harness is orchestrated by k6's `exec` extension to run 1,000 concurrent Python coroutines and feed results back to InfluxDB.

---

## 3. Load Profiles

### 3.1 Profile Definitions

```
Profile 1: STEADY STATE (Baseline)
────────────────────────────────────
VUs: 200 (TTS 100, STT 40, API 60)
Duration: 30 minutes
Purpose: Establish regression baseline
Frequency: Every release candidate

Profile 2: RAMP UP (Scaling Validation)
────────────────────────────────────────
     1000 VUs ──────────────────┐
                                │   hold 20 min
      200 VUs ─┐ ramp 10 min    │                  └── ramp down
               0                10min              30min
Purpose: Validate auto-scaling triggers and SLI maintenance under load growth

Profile 3: SPIKE (Resilience)
───────────────────────────────
              10× spike (2000 VUs, 5 min burst)
  200 VUs ───┐                  ┌─── 200 VUs (recovery)
             └──────────────────┘
Purpose: Validate graceful handling of sudden viral traffic

Profile 4: ENDURANCE (Soak)
────────────────────────────
700 VUs ────────────────────────────────────── (24 hours)
Purpose: Detect memory leaks, connection pool exhaustion, disk fill, metric drift
```

### 3.2 Ramp-Up Stages (k6 config)

```javascript
// k6/profiles/ramp-up.js
export const options = {
  scenarios: {
    ramp: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '2m',  target: 50 },   // warm up
        { duration: '5m',  target: 200 },  // normal load
        { duration: '3m',  target: 500 },  // ramp to peak
        { duration: '10m', target: 1000 }, // peak hold
        { duration: '5m',  target: 200 },  // scale down
        { duration: '5m',  target: 0 },    // drain
      ],
    },
  },
};
```

---

## 4. TTS Service Benchmarks

### 4.1 Throughput: Characters per Second

| Model Tier | GPU Type | Batch Size | Chars/Sec (single GPU) | Chars/Sec (4-GPU node) |
|------------|----------|------------|------------------------|------------------------|
| Standard | A10G | 8 | 12,000 | 45,000 |
| Premium | A100 80GB | 16 | 22,000 | 82,000 |
| Instant Clone | A10G | 4 | 8,000 | 30,000 |

### 4.2 TTFB by Text Length

| Text Length (chars) | p50 TTFB | p95 TTFB | p99 TTFB |
|--------------------:|---------|---------|---------|
| 50 | 45ms | 90ms | 150ms |
| 200 | 60ms | 120ms | 200ms |
| 500 | 80ms | 160ms | 280ms |
| 2,000 | 120ms | 220ms | 400ms |

### 4.3 Full Synthesis Latency by Text Length

| Text Length (chars) | p50 | p95 | p99 |
|--------------------:|-----|-----|-----|
| 200 | 350ms | 800ms | 1,400ms |
| 500 | 700ms | 1,800ms | 3,200ms |
| 2,000 | 2,200ms | 4,800ms | 8,000ms |
| 5,000 | 5,500ms | 10,000ms | 16,000ms |

*Note: 5,000-char requests are auto-chunked; latency reflects time-to-last-chunk.*

### 4.4 Streaming vs. Non-Streaming Comparison

| Mode | p95 TTFB | p95 Full Latency | Use Case |
|------|---------|-----------------|----------|
| Streaming (WebSocket) | 160ms | N/A (progressive) | Real-time playback |
| Streaming (HTTP chunked) | 180ms | N/A (progressive) | Web audio |
| Non-streaming (sync REST) | N/A | 1,800ms (500c) | Batch use cases |
| Async (job-based) | N/A | 1,200ms (500c) | Bulk generation |

---

## 5. STT Service Benchmarks

### 5.1 Throughput: Audio-Seconds per Second (Real-Time Factor)

| Model | Language | GPU | Real-Time Factor | Audio-Sec Processed/Sec |
|-------|----------|-----|-----------------|------------------------|
| Whisper Large v3 | ar-MSA | A10G | 58× | 58 |
| Whisper Large v3 | ar-EG | A10G | 52× | 52 |
| Whisper Large v3 | Mixed | A10G | 45× | 45 |
| Fine-tuned Arabic | ar-* | A100 | 80× | 80 |

### 5.2 Batch Transcription Latency

| Audio Duration | p50 | p95 | p99 |
|---------------:|-----|-----|-----|
| 10 seconds | 180ms | 400ms | 700ms |
| 1 minute | 1,100ms | 2,800ms | 5,000ms |
| 5 minutes | 5,200ms | 11,000ms | 18,000ms |
| 30 minutes | 28,000ms | 55,000ms | 90,000ms |

### 5.3 Real-Time Streaming STT

| Metric | Value |
|--------|-------|
| Word emission latency | p95 < 500ms |
| Partial result latency | p95 < 150ms |
| Max concurrent streams per A10G | 40 |
| End-of-utterance detection latency | p95 < 200ms |

### 5.4 Word Error Rate by Dialect (Benchmark)

| Dialect | WER (Current Model) | WER Target |
|---------|--------------------:|-----------|
| MSA | 6.2% | <10% |
| Egyptian | 9.8% | <12% |
| Gulf | 12.1% | <15% |
| Levantine | 13.4% | <15% |
| Moroccan | 17.9% | <20% |

---

## 6. Agent Engine Benchmarks

### 6.1 Connection Setup Time

| Metric | p50 | p95 | p99 |
|--------|-----|-----|-----|
| WebSocket handshake + agent init | 65ms | 180ms | 350ms |
| First TTS audio after agent greeting | 280ms | 520ms | 900ms |
| Total connection-to-first-audio | 345ms | 700ms | 1,250ms |

### 6.2 Turn-Around Latency (User Input → First Audio Byte)

This is the most critical latency for agent UX. It includes: STT finalization → LLM inference → TTS TTFB.

| Pipeline Component | p50 | p95 |
|-------------------|-----|-----|
| STT end-of-utterance detection | 120ms | 220ms |
| LLM first-token latency | 80ms | 160ms |
| TTS TTFB (first audio chunk) | 80ms | 160ms |
| **Total turn-around** | **280ms** | **540ms** |

*Target: p95 < 500ms. Current p95 at 540ms — tracking optimization work.*

### 6.3 Concurrent Capacity

| Metric | Value |
|--------|-------|
| Max concurrent conversations per EKS node (8× A10G) | 50 |
| Cluster capacity at peak (10 nodes) | 500 concurrent |
| Memory per active conversation | ~180MB |
| Cost per conversation-hour (A10G spot) | ~$0.018 |

---

## 7. Meeting Service Benchmarks

### 7.1 Room Lifecycle Latency

| Operation | p50 | p95 | p99 |
|-----------|-----|-----|-----|
| Create room (API) | 45ms | 120ms | 250ms |
| Join room (WebRTC) | 85ms | 230ms | 480ms |
| Leave room (cleanup) | 20ms | 60ms | 120ms |
| Transcription start (after join) | 150ms | 350ms | 600ms |

### 7.2 Audio End-to-End Latency

Measured as: speaker audio captured → transmitted → decoded at remote participant.

| Network Condition | p50 | p95 | p99 |
|-------------------|-----|-----|-----|
| Same region (intra-AZ) | 35ms | 75ms | 120ms |
| Cross-region (US ↔ GCC) | 85ms | 180ms | 280ms |
| Mobile (4G) | 110ms | 260ms | 420ms |

### 7.3 Scalability

| Metric | Value |
|--------|-------|
| Max participants per room | 50 |
| Max concurrent rooms per SFU node | 25 |
| Audio bitrate (Opus) | 32 kbps |
| CPU per active room (4 participants) | ~0.4 vCPU |
| Memory per active room | ~120MB |

---

## 8. GPU Inference Benchmarks

### 8.1 TTS Inference Throughput per GPU

| GPU | VRAM | Model Size | Batch=1 Chars/Sec | Batch=8 Chars/Sec | Batch=16 Chars/Sec |
|-----|------|-----------|------------------|------------------|-------------------|
| A10G | 24GB | 1.3B | 4,200 | 12,000 | 14,500 |
| A100 40GB | 40GB | 1.3B | 7,800 | 22,000 | 28,000 |
| A100 80GB | 80GB | 1.3B | 8,100 | 22,500 | 29,000 |
| A100 80GB | 80GB | 7B (future) | 3,200 | 9,500 | 12,000 |

### 8.2 Batch Size vs. Latency Curves

**TTS: Latency impact of batching (500-char input)**

| Batch Size | TTFB p95 | Full Latency p95 | Throughput Gain vs. Batch=1 |
|-----------|---------|-----------------|---------------------------|
| 1 | 90ms | 1,100ms | 1× |
| 4 | 130ms | 1,400ms | 3.6× |
| 8 | 180ms | 1,800ms | 6.8× |
| 16 | 280ms | 2,600ms | 11.2× |

*Optimal batch size: 8 — best balance of throughput and latency.*

### 8.3 GPU Utilization Targets

| State | Target GPU Utilization |
|-------|----------------------|
| Steady state (200 VUs) | 40–60% |
| Peak load (1000 VUs) | 75–90% |
| Auto-scale threshold | >85% for 2 minutes |
| De-scale threshold | <30% for 10 minutes |

---

## 9. Database & Cache Benchmarks

### 9.1 DynamoDB Query Latency

| Operation | p50 | p95 | p99 | Notes |
|-----------|-----|-----|-----|-------|
| GetItem (by PK) | 1.2ms | 3ms | 6ms | Single-region |
| PutItem | 1.5ms | 4ms | 8ms | Single-region |
| Query by GSI | 3ms | 8ms | 18ms | Up to 20 items |
| BatchGetItem (100 items) | 8ms | 18ms | 35ms | |
| TransactWrite (2 items) | 4ms | 10ms | 22ms | Billing ledger |

### 9.2 DynamoDB Write Throughput

| Workload | Target WCUs | Measured WCUs | Notes |
|---------|------------|--------------|-------|
| Metering events (peak) | 5,000/sec | 4,200/sec | Per-request metering |
| Job status updates | 2,000/sec | 1,800/sec | TTS/STT job tracking |
| Usage aggregation | 500/sec | 420/sec | 1-min rollups |

### 9.3 Redis Operation Latency

| Operation | p50 | p95 | p99 | Notes |
|-----------|-----|-----|-----|-------|
| GET | 0.3ms | 0.8ms | 1.5ms | In-cluster Redis |
| SET | 0.4ms | 0.9ms | 1.8ms | |
| XADD (stream) | 0.5ms | 1.1ms | 2.2ms | Event stream |
| XREAD (stream) | 0.8ms | 2ms | 4ms | Consumer group |
| INCR (rate limit) | 0.3ms | 0.7ms | 1.4ms | Atomic counter |
| Pub/Sub publish | 0.4ms | 1ms | 2ms | Agent event bus |

### 9.4 PostgreSQL (Billing Service) Query Latency

| Query | p50 | p95 | Notes |
|-------|-----|-----|-------|
| Invoice fetch by tenant | 2ms | 8ms | With index |
| Monthly usage aggregation | 15ms | 45ms | Pre-aggregated rollup |
| Subscription lookup | 1ms | 4ms | PK lookup |
| Payment event insert | 2ms | 6ms | Write path |

---

## 10. Acceptance Criteria & Enforcement

### 10.1 Pass/Fail Decision Matrix

| Scenario | Action |
|----------|--------|
| Any primary SLI p95 exceeds target by <10% | **Warning** — alert SRE, allow deployment with approval |
| Any primary SLI p95 exceeds target by 10–50% | **Block deployment** — performance investigation required |
| Any primary SLI p95 exceeds target by >50% | **Block deployment** — P1 incident opened automatically |
| Error rate >0.1% during load test | **Block deployment** |
| Any p99 exceeds 2× the p95 target | **Warning + investigation ticket** |
| Throughput regression >10% vs. baseline | **Block deployment** |
| Endurance test: memory growth >20% over 24h | **Block deployment** — memory leak investigation |

### 10.2 Benchmark Artifact Storage

Each benchmark run produces:
- JSON summary (stored in S3 `s3://sawt-perf-results/`)
- Grafana dashboard screenshot (PNG, archived)
- Regression delta vs. previous baseline (auto-calculated)
- PR comment with results table (via GitHub Actions bot)

### 10.3 Baseline Update Process

Baselines are updated when:
1. A deliberate performance improvement lands and is validated
2. Infrastructure is upgraded (new GPU type, larger nodes)
3. Model version changes that affect inference throughput

Baseline updates require **two engineering sign-offs** and are tracked in a `PERF_CHANGELOG.md` file.

### 10.4 On-Call Escalation for Performance Incidents

```
Load test failure detected
        │
        ▼
Automated Slack alert → #sre-alerts
        │
   [15 min SLA]
        │
        ▼
SRE on-call acknowledges + begins investigation
        │
   [30 min SLA]
        │
  Root cause identified?
     Yes → Deploy fix or rollback
     No  → Escalate to ML Platform / Backend lead
```
