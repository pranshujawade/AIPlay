---
sidebar_position: 3
title: "Observability Strategy"
---

# Observability Strategy

**Platform:** Sawt AI — Arabic Voice AI  
**Version:** 1.0  
**Last Updated:** 2026-03-12  
**Related Documents:** [HLD: Infrastructure Architecture](../02-architecture/infrastructure-architecture.md) · [HLD: System Architecture](../02-architecture/system-architecture-hld.md) · [GPU Serving Architecture](./gpu-serving-architecture.md) · [CI/CD Pipeline Design](./cicd-pipeline-design.md) · [Billing LLD](../04-lld/billing-and-metering-lld.md)

---

## 1. Overview

Sawt AI's observability strategy rests on three complementary pillars:

| Pillar | Tool Stack | Purpose |
|--------|-----------|---------|
| **Logging** | Fluent Bit → CloudWatch Logs / Datadog | Structured event records, audit trail, debugging |
| **Metrics** | Prometheus + Grafana | Time-series data, SLI measurement, alerting |
| **Tracing** | OpenTelemetry SDK → AWS X-Ray / Jaeger | Distributed request correlation, latency profiling |

All three pillars are wired together by a common **correlation ID** (`X-Request-ID` / `x-b3-traceid`) that flows through every service boundary, making it possible to go from a Grafana latency spike → Datadog log stream → X-Ray trace → source service in under 60 seconds.

```mermaid
graph TD
    subgraph Services["Sawt AI Services"]
        S1[TTS Service]
        S2[STT Service]
        S3[Control Plane]
        S4[Billing Service]
        S5[Agent Runtime]
    end

    subgraph Collection["Collection Layer"]
        FB[Fluent Bit Sidecar<br/>structured JSON logs]
        OTel[OpenTelemetry SDK<br/>auto-instrumented]
        DCGM[DCGM Exporter<br/>GPU metrics]
        Prom_SC[Prometheus Scrape<br/>/metrics endpoint]
    end

    subgraph Storage["Storage & Query"]
        CW[CloudWatch Logs<br/>log retention + search]
        DD[Datadog<br/>APM + log analytics]
        PromDB[Prometheus TSDB<br/>15d retention]
        XRay[AWS X-Ray<br/>trace storage 30d]
    end

    subgraph Visualisation["Visualisation & Alerting"]
        Graf[Grafana<br/>dashboards]
        AM[Alertmanager<br/>routing rules]
        PD[PagerDuty<br/>on-call paging]
        StatPage[Status Page<br/>status.sawt.ai]
    end

    S1 & S2 & S3 & S4 & S5 --> FB
    S1 & S2 & S3 & S4 & S5 --> OTel
    S1 & S2 & S3 & S4 & S5 --> Prom_SC

    FB --> CW
    FB --> DD
    OTel --> XRay
    OTel --> DD
    Prom_SC --> PromDB
    DCGM --> PromDB

    PromDB --> Graf
    CW --> Graf
    XRay --> Graf
    DD --> Graf

    PromDB --> AM
    AM --> PD
    PD --> StatPage
```

---

## 2. Logging

### 2.1 Architecture

**Fluent Bit** runs as a sidecar container in every pod (not DaemonSet) to avoid cross-namespace log mixing and to support per-service routing rules. Logs are shipped to two destinations in parallel:

- **Amazon CloudWatch Logs** — primary, 30-day hot retention + S3 export for long-term cold storage
- **Datadog** — secondary, for cross-service search, anomaly detection, and live tail

```mermaid
flowchart LR
    App[Application Container<br/>stdout/stderr JSON]
    FB2[Fluent Bit Sidecar<br/>parser + filter]
    CW2[CloudWatch Logs<br/>/sawt/{env}/{service}]
    DD2[Datadog Logs<br/>indexes: main, audit]
    S3Log[S3: sawt-logs-archive<br/>cold storage 7yr for audit]

    App -->|shared volume /var/log| FB2
    FB2 --> CW2
    FB2 --> DD2
    CW2 -->|subscription filter| S3Log
```

### 2.2 Structured Log Format

All services emit **newline-delimited JSON** to stdout. The schema is enforced by a shared `@sawt/telemetry` library:

```json
{
  "timestamp": "2026-03-12T14:22:07.123Z",
  "level": "INFO",
  "service": "tts-service",
  "version": "2.4.1",
  "environment": "production",
  "request_id": "req_01HXYZ9ABC123",
  "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736",
  "span_id": "00f067aa0ba902b7",
  "workspace_id": "ws_01HXYZ12345",
  "user_id": "user_01HXYZABC",
  "correlation_id": "req_01HXYZ9ABC123",
  "message": "TTS synthesis completed",
  "duration_ms": 143,
  "model": "fastspeech2_ar",
  "characters": 234,
  "voice_id": "voice_01HXYZDEF",
  "dialect": "gulf"
}
```

**Mandatory fields** (validated at startup): `timestamp`, `level`, `service`, `request_id`, `workspace_id`.  
**Optional but standard**: `trace_id`, `span_id`, `user_id`, `duration_ms`.

### 2.3 Log Levels and Retention

| Level | Use Case | Sampling |
|-------|---------|---------|
| ERROR | Unexpected failures, exceptions | 100% |
| WARN | Degraded operation, retried requests | 100% |
| INFO | Request start/complete, key state transitions | 100% |
| DEBUG | Detailed internals, variable dumps | 1% in prod (env flag) |

### 2.4 Audit Logs

Security-sensitive operations (API key creation, voice clone consent, billing adjustments) are written to a **separate audit log stream** with an additional `audit: true` field. Audit logs bypass normal retention and are shipped directly to S3 with a 7-year lifecycle policy (regulatory compliance for GCC/EU markets).

---

## 3. Metrics

### 3.1 Prometheus Setup

Prometheus runs in the `monitoring` namespace as a StatefulSet with 15-day local TSDB retention and 6-month S3 remote storage via Thanos.

```mermaid
flowchart LR
    subgraph Scrapers["Prometheus Scrape Targets"]
        Svcs[Service /metrics\nHTTP :9090]
        Triton2[Triton /metrics\nHTTP :8002]
        DCGM3[DCGM Exporter\n:9400]
        Node[Node Exporter\n:9100]
        KSM[kube-state-metrics\n:8080]
    end
    Prom3[Prometheus] -->|scrape 15s| Scrapers
    Prom3 --> Thanos[Thanos Sidecar\nS3 long-term storage]
    Prom3 --> Graf3[Grafana]
    Prom3 --> AM3[Alertmanager]
```

### 3.2 Service-Level Metrics

**Key metrics emitted by each service (RED method + extras):**

| Service | Metric | Type | Description |
|---------|--------|------|-------------|
| All | `http_requests_total\{status,method,route\}` | Counter | Request rate and error rate |
| All | `http_request_duration_seconds\{route\}` | Histogram | Latency (P50/P95/P99) |
| TTS | `sawt_tts_synthesis_duration_seconds` | Histogram | End-to-end synthesis latency |
| TTS | `sawt_tts_characters_total` | Counter | Characters synthesised (billing unit) |
| TTS | `sawt_tts_ttfb_seconds` | Histogram | Time to first audio byte |
| STT | `sawt_stt_transcription_duration_seconds` | Histogram | Transcription latency per audio second |
| STT | `sawt_stt_audio_seconds_total` | Counter | Audio seconds processed |
| STT | `sawt_stt_word_error_rate_gauge` | Gauge | WER from periodic test set (quality) |
| Voice Cloning | `sawt_cloning_embedding_duration_seconds` | Histogram | Speaker embedding extraction latency |
| Voice Cloning | `sawt_cloning_voice_profiles_total` | Gauge | Active voice profiles per workspace |
| Billing | `sawt_billing_credits_consumed_total\{workspace,tier\}` | Counter | Credit consumption rate |
| Billing | `sawt_billing_metering_lag_seconds` | Gauge | Lag between API call and metering record |
| Agent Runtime | `sawt_agent_session_duration_seconds` | Histogram | Agent conversation length |
| Agent Runtime | `sawt_agent_tool_calls_total\{tool,status\}` | Counter | Tool call success/failure |
| Control Plane | `sawt_api_key_requests_total\{workspace\}` | Counter | Per-workspace API usage |

### 3.3 GPU Metrics (DCGM)

See [GPU Serving Architecture §8](./gpu-serving-architecture.md) for the full DCGM metric catalogue. Key GPU metrics surfaced in Grafana:

| Metric | Alert |
|--------|-------|
| GPU Utilisation % | > 95% for 5m (saturation) |
| VRAM Used (MB) | > 22,000 MB (near A10G limit) |
| GPU Temperature °C | > 83°C |
| Inference Queue P95 (µs) | > 50,000 µs (50 ms) |
| Xid Errors | Any > 0 (hardware fault) |

### 3.4 Business Metrics

Business metrics are computed from metering events and exposed as Prometheus gauges via the Billing Service:

| Metric | Description |
|--------|-------------|
| `sawt_business_api_calls_total\{api,tier\}` | Total API calls by endpoint and plan |
| `sawt_business_active_workspaces_gauge` | Workspaces with ≥1 API call in last 24h |
| `sawt_business_credits_mrr_gauge` | Estimated MRR from credit purchases (last 30d) |
| `sawt_business_audio_hours_total` | Total audio hours generated (all customers) |
| `sawt_business_new_signups_total` | New workspace registrations |

---

## 4. Distributed Tracing

### 4.1 OpenTelemetry Setup

All Sawt services instrument with the **OpenTelemetry SDK** (auto-instrumentation where available, manual spans for critical paths). Traces are exported to two backends:

- **AWS X-Ray** — primary, native integration, no egress cost within AWS
- **Jaeger** (in-cluster) — for local development and staging low-latency querying

```mermaid
sequenceDiagram
    participant Client2 as API Client
    participant Kong2 as Kong Gateway
    participant TTS2 as TTS Service
    participant Triton3 as Triton (GPU)
    participant S3_2 as S3 (audio output)
    participant XRay2 as AWS X-Ray

    Client2->>Kong2: POST /v1/tts/synthesize\nX-Request-ID: req_01HXYZ
    Kong2->>TTS2: forward + inject traceparent header
    TTS2->>Triton3: gRPC InferRequest\n(trace context propagated)
    Triton3-->>TTS2: InferResponse (audio tensor)
    TTS2->>S3_2: PutObject (audio file)
    S3_2-->>TTS2: ETag
    TTS2-->>Kong2: 200 + audio stream
    Kong2-->>Client2: streamed audio

    TTS2-)XRay2: export spans (async)
    Triton3-)XRay2: export spans (async)
```

### 4.2 Trace Context Propagation

Trace context (`traceparent` W3C header) is propagated across all boundaries:

| Boundary | Propagation Mechanism |
|----------|-----------------------|
| HTTP/REST | `traceparent` + `tracestate` W3C headers |
| gRPC | `grpc-trace-bin` metadata header |
| SQS messages | `AWSTraceHeader` attribute |
| EventBridge events | `detail.traceparent` field in event body |
| Aurora queries | Not traced at query level (only at service call level) |

```typescript
// Shared telemetry bootstrap — @sawt/telemetry package
import { NodeSDK } from '@opentelemetry/sdk-node';
import { AWSXRayPropagator } from '@opentelemetry/propagator-aws-xray';
import { AWSXRayIdGenerator } from '@opentelemetry/id-generator-aws-xray';
import { XRayExporter } from '@opentelemetry/exporter-trace-otlp-http';

const sdk = new NodeSDK({
  traceExporter: new XRayExporter({
    endpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
  }),
  idGenerator: new AWSXRayIdGenerator(),
  textMapPropagator: new AWSXRayPropagator(),
  serviceName: process.env.SERVICE_NAME,
});

sdk.start();
```

### 4.3 Sampling Strategy

| Environment | Head Sampling Rate | Tail-Based (X-Ray) |
|-------------|-------------------|---------------------|
| Production | 5% (reservoir: 100 req/s) | All error traces kept |
| Staging | 100% | All traces kept |
| Dev | 100% | All traces kept |

X-Ray's **reservoir sampling** ensures at least 100 traces/second are captured regardless of traffic volume, even at 5% head sample rate.

---

## 5. SLI / SLO Definitions

### 5.1 Service Level Indicators and Objectives

| Service | SLI | SLO Target | Measurement Window |
|---------|-----|------------|-------------------|
| TTS (streaming) | Time to First Audio Byte (TTFB) < 200ms | 99.0% of requests | Rolling 30 days |
| TTS (batch) | P95 synthesis latency < 2s per 1000 chars | 99.5% | Rolling 30 days |
| STT (real-time) | Transcription latency < 500ms for 10s audio | 99.0% | Rolling 30 days |
| API Gateway | Request success rate (non-5xx) | 99.9% | Rolling 30 days |
| API Gateway | P99 latency < 1000ms | 99.5% | Rolling 30 days |
| Voice Cloning | Clone profile creation < 10s | 99.0% | Rolling 30 days |
| Agent Runtime | Agent response turn latency < 500ms | 95.0% | Rolling 30 days |
| Platform Availability | Uptime (availability) | 99.9% | Calendar month |

### 5.2 Error Budget Policy

```
Error Budget = 1 - SLO target
TTS TTFB SLO = 99.0%  →  Error budget = 1.0% of requests per 30 days

At current scale (5M req/day):
  Monthly request volume = 150M requests
  Error budget = 1.5M requests that may exceed 200ms TTFB
```

| Error Budget Consumed | Action |
|----------------------|--------|
| 0–50% | Normal operations. Proactive reliability work encouraged. |
| 50–75% | Reliability work gets scheduling priority. No new features that increase risk. |
| 75–90% | Freeze new deployments to affected service. Incident review. |
| 90–100% | Emergency reliability sprint. CTO notification. |
| > 100% | Post-incident review mandatory. Customer SLA credits may apply. |

Error budgets are tracked in a dedicated **SLO dashboard** in Grafana, visible to all engineers.

---

## 6. Alerting

### 6.1 Alert Hierarchy

```mermaid
flowchart TD
    Alert[Alert fires\nAlertmanager] --> Router{Severity?}
    Router -->|P1| P1["P1 — Page Immediately\nPagerDuty HIGH urgency\nEngineer on-call woken\nResponse SLA: 5 min"]
    Router -->|P2| P2["P2 — Page in 15 min\nPagerDuty LOW urgency\nEscalates to P1 if no ACK\nResponse SLA: 30 min"]
    Router -->|P3| P3["P3 — Create Ticket\nJira ticket auto-created\nReviewed in next standup\nResponse SLA: next business day"]
    Router -->|info| Info["Info — Slack #alerts-info\nNo action required\nFor awareness only"]
```

### 6.2 Alert Rules

```yaml
# Prometheus Alert Rules — sawt-platform
groups:
  - name: sli.tts
    rules:
      - alert: TTSTTFBSLOBreach
        expr: |
          histogram_quantile(0.99, rate(sawt_tts_ttfb_seconds_bucket[5m])) > 0.20
        for: 5m
        labels:
          severity: P1
          team: ml-platform
        annotations:
          summary: "TTS TTFB P99 exceeds 200ms SLO"
          runbook: "https://runbooks.sawt.ai/tts/ttfb-degradation"

      - alert: TTSErrorRateHigh
        expr: |
          rate(http_requests_total{service="tts-service",status=~"5.."}[5m])
          /
          rate(http_requests_total{service="tts-service"}[5m]) > 0.01
        for: 2m
        labels:
          severity: P1
          team: ml-platform
        annotations:
          summary: "TTS error rate exceeds 1%"

  - name: sli.availability
    rules:
      - alert: APIAvailabilityBelow999
        expr: |
          avg_over_time(
            (rate(http_requests_total{status!~"5.."}[5m])
            / rate(http_requests_total{}[5m]))[30d:5m]
          ) < 0.999
        labels:
          severity: P1
          team: platform

  - name: infrastructure.gpu
    rules:
      - alert: GPUVRAMCritical
        expr: DCGM_FI_DEV_FB_USED > 22000
        for: 2m
        labels:
          severity: P2
          team: ml-platform
        annotations:
          summary: "GPU VRAM usage critical (>22GB / 24GB A10G)"

      - alert: GPUXidError
        expr: increase(DCGM_FI_DEV_XID_ERRORS[5m]) > 0
        labels:
          severity: P1
          team: ml-platform
        annotations:
          summary: "GPU hardware Xid error detected — potential hardware failure"

  - name: business.billing
    rules:
      - alert: MeteringLagHigh
        expr: sawt_billing_metering_lag_seconds > 300
        for: 5m
        labels:
          severity: P2
          team: billing
        annotations:
          summary: "Billing metering lag exceeds 5 minutes"
```

---

## 7. Dashboards

### 7.1 Dashboard Catalogue

| Dashboard | Audience | Key Panels |
|-----------|---------|-----------|
| **Service Overview** | All engineers | Request rate, error rate, P95 latency, saturation per service |
| **GPU Cluster** | ML Platform | GPU utilisation, VRAM, temperature, inference queue depth, power |
| **TTS Deep Dive** | TTS team | TTFB heatmap, synthesis duration by dialect/model, character throughput |
| **STT Deep Dive** | STT team | Transcription latency, WER trend, audio seconds processed |
| **Billing & Metering** | Billing + Finance | Credits consumed by workspace, MRR trend, metering lag |
| **Agent Conversations** | Product + AI team | Session volume, turn latency, tool call success rates, LLM token usage |
| **Customer Usage** | Customer Success | Per-workspace API call volume, credit balance, API error rate |
| **SLO / Error Budget** | Engineering + CTO | Error budget burn rate, SLO compliance per service |
| **DORA Metrics** | Engineering leads | Deploy frequency, MTTD, MTTR, change failure rate |
| **Security** | Security team | Auth failures, rate-limit events, WAF blocks, unusual API patterns |

### 7.2 Service Overview Dashboard Layout

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Sawt AI — Service Overview                    Time: Last 1h  Refresh: 30s│
├─────────────────────────────────────────────────────────────────────────┤
│ [SLO Status: ✅ TTS] [✅ STT] [✅ API] [⚠️ Agent] [✅ Billing]         │
├────────────────┬────────────────┬────────────────┬───────────────────────┤
│ Request Rate   │ Error Rate     │ P95 Latency    │ Active Pods           │
│ 14,230 req/m   │ 0.08%          │ 187ms (TTS)    │ TTS:4  STT:3  CLN:2  │
├────────────────┴────────────────┴────────────────┴───────────────────────┤
│ [Time Series: request rate by service — stacked area 1h]                 │
├─────────────────────────────────────────────────────────────────────────┤
│ [Heatmap: TTS TTFB latency distribution over time]                       │
├─────────────────────────────────────────────────────────────────────────┤
│ [Table: Top 10 workspaces by API call volume — last 1h]                  │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 8. Request Correlation

A single `X-Request-ID` (Sawt-generated ULID) is the primary correlation key across all observability pillars:

```mermaid
flowchart LR
    Req[Incoming Request\nX-Request-ID: req_01HXYZ] --> Kong3[Kong Gateway\ninjects traceparent]
    Kong3 --> TTSVC[TTS Service\nlogs: request_id=req_01HXYZ\ntrace_id=4bf92f35...]
    TTSVC --> TritonGRPC[Triton gRPC\ngrpc metadata: traceparent]
    TTSVC --> SQS2[SQS Message\nAWSTraceHeader attribute]

    subgraph Observability Lookup
        Log[CloudWatch / Datadog\nSearch: request_id=req_01HXYZ\n→ full log sequence]
        Trace[X-Ray / Jaeger\nSearch: trace_id=4bf92f35\n→ end-to-end span waterfall]
        Metric[Grafana\nAnnotation: deployed sha at req time\nrequest rate spike context]
    end

    TTSVC --> Log
    TTSVC --> Trace
    Kong3 --> Metric
```

**End-to-end debugging workflow for a customer complaint:**

1. Get `X-Request-ID` from customer (included in all API error responses)
2. Search Datadog: `@request_id:req_01HXYZ` → see all log lines across services
3. Extract `trace_id` from logs → open X-Ray trace map → identify slowest span
4. Navigate to Grafana `Service Overview` → annotate time window → correlate latency spike

---

## 9. Cost Monitoring

### 9.1 AWS Cost Attribution

All AWS resources are tagged with:

```
sawt:environment = prod | staging | dev
sawt:service = tts | stt | cloning | billing | agent | control-plane
sawt:team = ml-platform | backend | frontend | data
sawt:workspace = (for per-customer resource tagging where applicable)
```

### 9.2 Cost Monitoring Tools

| Tool | Purpose |
|------|---------|
| AWS Cost Explorer | Monthly spend trends, service breakdowns, anomaly detection |
| AWS Budgets | Alerts when spend exceeds 80% / 100% of monthly budget |
| Grafana (CloudWatch Cost metrics) | Real-time hourly spend by service tag |
| Infracost (CI) | Cost delta estimate on every Terraform/Helm PR |

### 9.3 Per-Service Cost Dashboard

A Grafana dashboard consumes AWS Cost Explorer data via CloudWatch metrics namespace `AWS/Billing`. Key panels:

- Daily spend by `sawt:service` tag (stacked bar)
- GPU compute cost vs total compute (pie)
- Cost per 1,000 API calls (derived: billing / call counter)
- Budget burn rate (projected vs actual)

Target unit economics: GPU cost per TTS character < \$0.000003 at scale.

---

## 10. Cross-References

- **ADR-004** — Database Strategy: Aurora and DynamoDB observability considerations
- **HLD: Infrastructure Architecture** §9 — Monitoring stack placement in VPC
- **GPU Serving Architecture** §8 — DCGM exporter and GPU-specific metrics
- **CI/CD Pipeline Design** §12 — DORA metrics pipeline
- **Billing LLD** §10 — Metering lag SLO and credit consumption metrics
- **Disaster Recovery Plan** (this doc set) — Alert escalation during incidents

---

*Document maintained by the Sawt AI Platform Engineering team. Observability tool access: contact the SRE squad for Grafana and PagerDuty on-call rotation management.*
