---
sidebar_position: 1
title: "GPU Serving Architecture"
---

# GPU Serving Architecture

**Platform:** Sawt AI — Arabic Voice AI  
**Version:** 1.0  
**Last Updated:** 2026-03-12  
**Related Documents:** [ADR-003: Model Serving Infrastructure](../03-adrs/ADR-003-model-serving-infrastructure.md) · [HLD: Infrastructure Architecture](../02-architecture/infrastructure-architecture.md) · [TTS LLD](../04-lld/tts-service-lld.md) · [STT LLD](../04-lld/stt-service-lld.md) · [Voice Cloning LLD](../04-lld/voice-cloning-service-lld.md)

---

## 1. Overview

Sawt AI's audio intelligence pipeline is compute-intensive by nature: Arabic TTS, STT, real-time voice cloning, sound-effects generation, and music synthesis each run deep neural networks that require GPU acceleration for production-grade latency. This document describes how GPU resources are provisioned, scheduled, loaded, monitored, scaled, and cost-optimised on AWS EKS.

All GPU workloads run inside NVIDIA Triton Inference Server containers exposed over gRPC and REST. Model artefacts are stored in Amazon S3 and pulled to Triton's model repository at pod startup. Auto-scaling is driven by KEDA reacting to SQS queue depth and custom GPU utilisation metrics exposed by NVIDIA DCGM Exporter.

---

## 2. GPU Instance Selection

### 2.1 Inference Nodes — g5.xlarge (A10G 24 GB)

| Attribute | Value |
|-----------|-------|
| GPU | NVIDIA A10G |
| VRAM | 24 GB GDDR6 |
| vCPU | 4 |
| RAM | 16 GB |
| Network | Up to 10 Gbps |
| On-Demand price (us-east-1) | ~\$1.006 / hr |
| Spot discount | ~65–70% |

**Rationale:** The A10G strikes the best cost/performance balance for medium-batch inference. Its 24 GB VRAM comfortably holds our largest single model (Arabic FastSpeech2 + HiFi-GAN vocoder, ~8 GB) with room for concurrent requests. Tensor Cores accelerate mixed-precision FP16 inference. The g5 family supports the latest CUDA 12.x driver stack and ships with NVMe local storage for fast model warm-up.

### 2.2 Large-Batch / High-Throughput Inference — g5.12xlarge (4× A10G)

Used for batch dubbing pipelines and high-traffic workspace tiers where multiple models run concurrently on a single node.

### 2.3 Training & Fine-Tuning Nodes — p4d.24xlarge (8× A100 80 GB)

| Attribute | Value |
|-----------|-------|
| GPU | 8× NVIDIA A100 SXM4 |
| VRAM | 80 GB per GPU |
| vCPU | 96 |
| RAM | 1152 GB |
| NVLink | 600 GB/s |
| On-Demand price | ~\$32.77 / hr |

**Rationale:** Used exclusively for periodic fine-tuning of Arabic voice models (dialect adaptation, new speaker cloning). p4d nodes are provisioned via KEDA scale-from-zero: a dedicated "training" node group starts from 0 nodes and scales to *N* only when a training job is queued, then scales back to 0 within 10 minutes of job completion. This keeps training cost near \$0 when idle.

### 2.4 Node Group Summary

| Node Group | Instance | GPU | Purpose | Min | Max | Strategy |
|------------|----------|-----|---------|-----|-----|----------|
| `gpu-inference-standard` | g5.xlarge | A10G 24 GB | TTS, STT, SFX | 2 | 20 | Mixed On-Demand + Spot |
| `gpu-inference-large` | g5.12xlarge | 4× A10G | Batch dubbing | 0 | 4 | On-Demand |
| `gpu-training` | p4d.24xlarge | 8× A100 | Model training | 0 | 2 | On-Demand (scale-to-zero) |
| `gpu-cloning` | g5.2xlarge | A10G 24 GB | Voice cloning | 1 | 8 | On-Demand (baseline 1) |

---

## 3. NVIDIA Triton Inference Server Deployment

### 3.1 Architecture Diagram

```mermaid
graph TD
    subgraph Internet
        Client[API Client]
    end

    subgraph AWS["AWS EKS Cluster"]
        subgraph Ingress["Ingress Layer"]
            ALB[Application Load Balancer]
            Kong[Kong API Gateway]
        end

        subgraph TritonNS["triton namespace"]
            direction TB
            TTS_SVC[tts-triton Service<br/>ClusterIP gRPC:8001]
            STT_SVC[stt-triton Service<br/>ClusterIP gRPC:8001]
            CLN_SVC[cloning-triton Service<br/>ClusterIP gRPC:8001]
            SFX_SVC[sfx-triton Service<br/>ClusterIP gRPC:8001]
            MUS_SVC[music-triton Service<br/>ClusterIP gRPC:8001]

            TTS_POD["TTS Triton Pod<br/>g5.xlarge · A10G<br/>models: fastspeech2_ar, hifigan"]
            STT_POD["STT Triton Pod<br/>g5.xlarge · A10G<br/>models: whisper_ar_large"]
            CLN_POD["Cloning Triton Pod<br/>g5.2xlarge · A10G<br/>models: resemblyzer, yourtts_ar"]
            SFX_POD["SFX Triton Pod<br/>g5.xlarge · A10G<br/>models: audioldm2_ar"]
            MUS_POD["Music Triton Pod<br/>g5.xlarge · A10G<br/>models: musicgen_ar"]

            TTS_SVC --> TTS_POD
            STT_SVC --> STT_POD
            CLN_SVC --> CLN_POD
            SFX_SVC --> SFX_POD
            MUS_SVC --> MUS_POD
        end

        subgraph Storage["Model Repository"]
            S3[S3: sawt-model-repo<br/>versioned model artefacts]
            ECR[ECR: triton-server image]
        end

        subgraph Monitoring["Observability"]
            DCGM[NVIDIA DCGM Exporter<br/>DaemonSet on GPU nodes]
            Prom[Prometheus]
            Graf[Grafana]
            KEDA2[KEDA ScaledObjects]
        end
    end

    Client --> ALB --> Kong
    Kong --> TTS_SVC
    Kong --> STT_SVC
    Kong --> CLN_SVC
    Kong --> SFX_SVC
    Kong --> MUS_SVC

    TTS_POD -- "pull model artefacts at startup" --> S3
    STT_POD --> S3
    CLN_POD --> S3
    SFX_POD --> S3
    MUS_POD --> S3

    DCGM --> Prom --> Graf
    Prom --> KEDA2 --> TritonNS
```

### 3.2 Triton Pod Spec (Canonical)

```yaml
# Example: tts-triton Deployment (abbreviated)
apiVersion: apps/v1
kind: Deployment
metadata:
  name: tts-triton
  namespace: triton
spec:
  replicas: 2
  selector:
    matchLabels:
      app: tts-triton
  template:
    spec:
      nodeSelector:
        node.kubernetes.io/instance-type: g5.xlarge
      tolerations:
        - key: nvidia.com/gpu
          operator: Exists
          effect: NoSchedule
      initContainers:
        - name: model-sync
          image: amazon/aws-cli:latest
          command:
            - aws
            - s3
            - sync
            - s3://sawt-model-repo/tts/current/
            - /model-repo/
          volumeMounts:
            - name: model-repo
              mountPath: /model-repo
      containers:
        - name: triton
          image: 123456789.dkr.ecr.us-east-1.amazonaws.com/triton-server:24.01-py3
          args:
            - tritonserver
            - --model-repository=/model-repo
            - --grpc-port=8001
            - --http-port=8000
            - --metrics-port=8002
            - --log-verbose=1
          ports:
            - containerPort: 8001  # gRPC
            - containerPort: 8000  # HTTP
            - containerPort: 8002  # Prometheus metrics
          resources:
            limits:
              nvidia.com/gpu: "1"
              memory: 14Gi
            requests:
              nvidia.com/gpu: "1"
              memory: 12Gi
          readinessProbe:
            httpGet:
              path: /v2/health/ready
              port: 8000
            initialDelaySeconds: 60
            periodSeconds: 10
            failureThreshold: 6
          livenessProbe:
            httpGet:
              path: /v2/health/live
              port: 8000
            initialDelaySeconds: 90
            periodSeconds: 30
          volumeMounts:
            - name: model-repo
              mountPath: /model-repo
      volumes:
        - name: model-repo
          emptyDir: {}
```

---

## 4. GPU Memory Planning

### 4.1 VRAM Budget per Model

| Service | Model(s) | Precision | Estimated VRAM | Batch Size | P95 Latency | Notes |
|---------|---------|-----------|---------------|------------|-------------|-------|
| TTS | FastSpeech2-AR | FP16 | 2.1 GB | 8 | 120 ms | Encoder + variance adaptor |
| TTS | HiFi-GAN Vocoder | FP16 | 0.8 GB | 8 | 40 ms | Parallel waveform synthesis |
| TTS Ensemble | FastSpeech2 + HiFi-GAN | FP16 | 3.2 GB | 8 | 160 ms | Triton ensemble pipeline |
| STT | Whisper Large-v3 AR | FP16 | 6.2 GB | 4 | 350 ms (30s audio) | Self-attention heavy |
| STT | Whisper Distilled | INT8 | 1.8 GB | 16 | 180 ms | Fast-path for <10s clips |
| Voice Cloning | Resemblyzer (speaker emb.) | FP32 | 0.4 GB | 32 | 20 ms | Embedding extraction only |
| Voice Cloning | YourTTS-AR synthesis | FP16 | 5.8 GB | 2 | 800 ms | Cross-lingual style transfer |
| SFX | AudioLDM2-AR | FP16 | 9.1 GB | 1 | 4.2 s | Diffusion: 50 DDIM steps |
| Music | MusicGen-Medium-AR | FP16 | 7.6 GB | 1 | 8.0 s (30s audio) | Autoregressive token gen. |
| Music | MusicGen-Small-AR | FP16 | 3.8 GB | 2 | 3.5 s (15s audio) | Low-latency tier |

### 4.2 Node Packing Strategy

- **TTS pods:** Single g5.xlarge per replica. VRAM headroom allows 2× TTS ensembles per A10G if co-scheduling is enabled; currently single-model for isolation.
- **STT pods:** Whisper Large loads ~6.2 GB. One model per A10G. Distilled STT can be co-loaded alongside TTS (1.8 + 3.2 = 5.0 GB, fits within 24 GB).
- **Cloning pods:** Resemblyzer + YourTTS-AR = 6.2 GB. One replica per g5.2xlarge gives CPU headroom for pre/post processing.
- **SFX / Music pods:** These diffusion/autoregressive models approach 10 GB. Each runs alone on an A10G. A10G 24 GB leaves 14+ GB of headroom for batching or future model size growth.

---

## 5. Auto-Scaling Architecture

### 5.1 KEDA ScaledObjects

Sawt uses **KEDA (Kubernetes Event-Driven Autoscaler)** to drive Horizontal Pod Autoscaler decisions based on custom metrics beyond CPU/memory:

```mermaid
flowchart LR
    SQS[SQS Job Queue<br/>e.g. sawt-tts-jobs] -->|queue depth metric| KEDA
    DCGM2[DCGM Exporter<br/>GPU utilisation %] --> Prom2[Prometheus]
    Prom2 -->|PromQL metric| KEDA
    KEDA -->|scale up/down| HPA[HPA replicas]
    HPA -->|set replica count| Deployment[Triton Deployment]
    Deployment --> CA[Cluster Autoscaler<br/>provisions EC2 nodes]
```

```yaml
# KEDA ScaledObject — TTS Triton
apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata:
  name: tts-triton-scaler
  namespace: triton
spec:
  scaleTargetRef:
    name: tts-triton
  minReplicaCount: 2         # Always-hot baseline
  maxReplicaCount: 20
  cooldownPeriod: 120        # seconds before scaling down
  triggers:
    - type: aws-sqs-queue
      metadata:
        queueURL: https://sqs.us-east-1.amazonaws.com/ACCOUNT/sawt-tts-jobs
        queueLength: "5"     # Target: 5 messages per replica
        awsRegion: us-east-1
    - type: prometheus
      metadata:
        serverAddress: http://prometheus.monitoring:9090
        metricName: gpu_utilization_avg
        query: avg(DCGM_FI_DEV_GPU_UTIL{namespace="triton",pod=~"tts-triton-.*"})
        threshold: "75"       # Scale up when avg GPU > 75%
    - type: prometheus
      metadata:
        serverAddress: http://prometheus.monitoring:9090
        metricName: triton_inference_queue_duration_us
        query: histogram_quantile(0.95, rate(nv_inference_queue_duration_us_bucket{model="fastspeech2_ar"}[2m]))
        threshold: "50000"    # Scale up when P95 queue wait > 50ms
```

### 5.2 Scale-to-Zero for Training Nodes

```yaml
# KEDA ScaledJob — GPU Training
apiVersion: keda.sh/v1alpha1
kind: ScaledJob
metadata:
  name: arabic-tts-fine-tune
  namespace: training
spec:
  jobTargetRef:
    template:
      spec:
        nodeSelector:
          node.kubernetes.io/instance-type: p4d.24xlarge
  minReplicaCount: 0
  maxReplicaCount: 2
  triggers:
    - type: aws-sqs-queue
      metadata:
        queueURL: https://sqs.us-east-1.amazonaws.com/ACCOUNT/sawt-training-jobs
        queueLength: "1"
```

Training nodes return to 0 within 10 minutes of queue draining, eliminating idle p4d costs (~\$32/hr).

---

## 6. Dynamic Batching

### 6.1 Triton Dynamic Batching Configuration

Triton's **dynamic batcher** accumulates requests up to a configurable delay window and submits them as a single GPU kernel call, maximising hardware utilisation.

```python
# config.pbtxt for fastspeech2_ar
name: "fastspeech2_ar"
backend: "onnxruntime"
max_batch_size: 16

dynamic_batching {
  preferred_batch_size: [4, 8, 16]
  max_queue_delay_microseconds: 20000   # Wait up to 20ms to fill batch
  preserve_ordering: false
}

instance_group [
  { count: 1, kind: KIND_GPU, gpus: [0] }
]
```

### 6.2 Optimal Batch Sizes

| Model | Optimal Batch | Max Batch | Batching Strategy | Latency Impact |
|-------|--------------|-----------|-------------------|----------------|
| FastSpeech2-AR | 8 | 16 | Dynamic, 20ms window | +20ms for batching benefit |
| HiFi-GAN | 8 | 16 | Dynamic, 20ms window | +20ms |
| Whisper Large-v3 | 4 | 8 | Dynamic, 50ms window | +50ms acceptable for async |
| Whisper Distilled | 16 | 32 | Dynamic, 10ms window | Optimised for real-time |
| YourTTS-AR | 1 | 2 | Disabled (variable length) | Padding inefficient |
| AudioLDM2 | 1 | 2 | Disabled (diffusion async) | Batch via async queue |
| MusicGen | 1 | 1 | Disabled | Memory-bound |

---

## 7. Model Versioning and Deployment

### 7.1 Model Repository Structure in S3

```
s3://sawt-model-repo/
├── tts/
│   ├── fastspeech2_ar/
│   │   ├── 1/             # version 1 (stable)
│   │   │   └── model.onnx
│   │   ├── 2/             # version 2 (canary)
│   │   │   └── model.onnx
│   │   └── config.pbtxt
│   └── hifigan/
│       ├── 1/
│       └── config.pbtxt
├── stt/
│   └── whisper_ar_large/
└── ...
```

Triton supports multiple numeric version directories. The `config.pbtxt` declares which version is `LATEST` and which is pinned.

### 7.2 Blue-Green Deployment

```mermaid
sequenceDiagram
    participant Eng as ML Engineer
    participant S3 as S3 Model Repo
    participant Argo as ArgoCD
    participant Blue as Triton Blue (v1)
    participant Green as Triton Green (v2)
    participant LB as Kong / ALB

    Eng->>S3: Upload new model artefacts (version 2)
    Eng->>Argo: Update Helm values: image tag + model version
    Argo->>Green: Deploy Green pods (v2) — inactive
    Green->>S3: Pull model v2 artefacts
    Green-->>Argo: Readiness probe passes
    Argo->>LB: Switch traffic 100% → Green
    Note over LB: Blue still running (rollback target)
    Eng->>Argo: Confirm stable → terminate Blue
```

### 7.3 Canary Rollout (Progressive Traffic Shifting)

For models serving production traffic, a **canary rollout** shifts a percentage of traffic to the new version before full promotion:

| Stage | Green Traffic | Duration | Promotion Condition |
|-------|--------------|----------|---------------------|
| Canary-5 | 5% | 15 min | Error rate < 0.5%, latency < baseline + 20% |
| Canary-25 | 25% | 30 min | Same |
| Canary-50 | 50% | 30 min | Same |
| Full | 100% | Stable | Manual approval |

Controlled by Kong's weighted upstream plugin: two Triton services (`tts-triton-blue`, `tts-triton-green`) with adjustable weights.

### 7.4 Rollback

Rollback is a single `helm rollback` or `argocd app rollback` command that reverts the Helm release to the previous Triton image tag + model version pinning. Since model artefacts are never deleted from S3 (only superseded), rollback is instant.

---

## 8. GPU Monitoring

### 8.1 NVIDIA DCGM Exporter

DCGM (Data Center GPU Manager) is deployed as a **DaemonSet** on all GPU node groups, exporting Prometheus metrics on port `:9400`.

```yaml
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: dcgm-exporter
  namespace: monitoring
spec:
  selector:
    matchLabels:
      app: dcgm-exporter
  template:
    spec:
      nodeSelector:
        nvidia.com/gpu.present: "true"
      containers:
        - name: dcgm-exporter
          image: nvcr.io/nvidia/k8s/dcgm-exporter:3.3.0-3.2.0-ubuntu22.04
          ports:
            - containerPort: 9400
          securityContext:
            privileged: true
          volumeMounts:
            - name: proc
              mountPath: /proc
            - name: nvidia-install-dir-host
              mountPath: /usr/local/nvidia
      volumes:
        - name: proc
          hostPath:
            path: /proc
        - name: nvidia-install-dir-host
          hostPath:
            path: /usr/local/nvidia
```

### 8.2 Metrics Pipeline

```mermaid
flowchart LR
    DCGM_EXP[DCGM Exporter<br/>DaemonSet :9400] -->|scrape| Prom[Prometheus<br/>15s interval]
    Triton_Metrics[Triton /metrics<br/>:8002] -->|scrape| Prom
    Prom -->|query| Graf[Grafana]
    Prom -->|alert rules| AM[Alertmanager]
    AM -->|P1/P2 pages| PD[PagerDuty]
    Graf -->|dashboard| Team[Engineering Team]
```

### 8.3 Key GPU Metrics

| Metric (DCGM) | Description | Alert Threshold |
|---------------|-------------|----------------|
| `DCGM_FI_DEV_GPU_UTIL` | GPU compute utilisation % | < 10% for >10m (waste) or > 95% for >5m (saturation) |
| `DCGM_FI_DEV_MEM_COPY_UTIL` | Memory bus utilisation % | > 90% for >5m |
| `DCGM_FI_DEV_FB_USED` | Framebuffer (VRAM) used (MB) | > 22 000 MB (A10G near limit) |
| `DCGM_FI_DEV_GPU_TEMP` | GPU die temperature °C | > 83°C |
| `DCGM_FI_DEV_POWER_USAGE` | Power draw (W) | > 280W (A10G TDP = 300W) |
| `DCGM_FI_DEV_XID_ERRORS` | NVIDIA Xid error counter | Any value > 0 (hardware fault) |
| `DCGM_FI_DEV_ECC_DBE_VOL_TOTAL` | Double-bit ECC errors | Any value > 0 |

### 8.4 Triton Inference Metrics

| Metric | Description | SLO Target |
|--------|-------------|------------|
| `nv_inference_request_success` | Successful inference count | — |
| `nv_inference_request_failure` | Failed inference count | Error rate < 0.1% |
| `nv_inference_queue_duration_us` | Time spent in queue (µs) | P95 < 50 ms |
| `nv_inference_compute_duration_us` | Actual GPU compute time (µs) | Per-model SLO |
| `nv_inference_exec_count` | Inference batch executions | — |

---

## 9. Model Warm-Up Strategy

Cold-start latency for large models can exceed 30–90 seconds. Triton pods must be warm before receiving traffic.

### 9.1 Init Container Pre-load

The `model-sync` init container (shown in §3.2) runs an `aws s3 sync` before the Triton container starts. This ensures all model artefacts are on the local NVMe volume before Triton attempts to load them into GPU memory.

### 9.2 Triton Warm-Up Requests

Triton supports a `model_warmup` configuration block that runs synthetic inference requests during startup before marking the model as READY:

```python
# config.pbtxt — warm-up config
model_warmup [
  {
    name: "warmup_bs1"
    batch_size: 1
    inputs {
      key: "phoneme_ids"
      value: { dtype: TYPE_INT64, dims: [1, 128], zero_data: true }
    }
  },
  {
    name: "warmup_bs8"
    batch_size: 8
    inputs {
      key: "phoneme_ids"
      value: { dtype: TYPE_INT64, dims: [8, 128], zero_data: true }
    }
  }
]
```

### 9.3 Readiness Probe

The Kubernetes readiness probe queries Triton's `/v2/health/ready` endpoint. This endpoint returns HTTP 200 only when **all configured models** have been loaded into GPU memory and have completed their warm-up runs. Traffic is never forwarded to a pod with a failing readiness probe, eliminating cold-start latency for end users.

```yaml
readinessProbe:
  httpGet:
    path: /v2/health/ready
    port: 8000
  initialDelaySeconds: 60   # Time to sync models from S3
  periodSeconds: 10
  failureThreshold: 12       # 2 minutes total before pod fails
```

### 9.4 Pre-Warming on Scale-Out

When Cluster Autoscaler adds a new GPU node, the new Triton pod begins model loading immediately. KEDA's `cooldownPeriod` (120 seconds) is set slightly above the worst-case warm-up time to avoid oscillating scale events.

---

## 10. Cost Optimisation

### 10.1 Instance Purchasing Strategy

| Node Group | Strategy | Rationale |
|------------|----------|-----------|
| `gpu-inference-standard` (min=2) | 2× On-Demand Reserved (1yr) | Baseline always-on: ~41% savings vs On-Demand |
| `gpu-inference-standard` (burst) | Spot Instances (g5.xlarge) | 65–70% cheaper; acceptable for stateless inference |
| `gpu-inference-large` | On-Demand (no Spot) | Long-running batch jobs make Spot interruption costly |
| `gpu-cloning` (min=1) | 1× On-Demand Reserved | 1 baseline warm clone server |
| `gpu-cloning` (burst) | Spot | Short burst cloning jobs tolerate interruption |
| `gpu-training` | On-Demand (scale-to-zero) | P4d not available on Spot; zero cost when idle |

### 10.2 Inference Batching Cost Impact

Dynamic batching directly reduces cost per inference by maximising GPU utilisation. At 8× batch size, the effective cost per TTS request drops approximately 6–7× compared to batch_size=1 at the same throughput level.

### 10.3 Scale-to-Zero for Off-Peak SFX / Music

AudioLDM2 and MusicGen are used for batch creative workflows. Their KEDA ScaledObjects set `minReplicaCount: 0`, allowing full scale-to-zero during nights/weekends. Scale-up is triggered by SQS queue depth > 0 with a cold-start budget of 90 seconds (acceptable for async batch jobs).

### 10.4 Spot Interruption Handling

Inference pods are stateless. On a Spot interruption signal (2-minute warning via IMDS), the pod:
1. Stops accepting new requests (liveness probe returns unhealthy)
2. Drains in-flight requests to completion
3. Terminates gracefully

KEDA and Cluster Autoscaler replace the pod on a new node automatically. No request is dropped; at most a brief increase in queue depth occurs.

### 10.5 Monthly Cost Estimate (MVP scale)

| Resource | Qty | Hours/mo | $/hr | Monthly |
|----------|-----|----------|------|---------|
| g5.xlarge On-Demand Reserved (baseline 2) | 2 | 730 | \$0.58 (eff.) | \$847 |
| g5.xlarge Spot (avg burst 4) | 4 | 730 | \$0.34 | \$993 |
| g5.2xlarge On-Demand (cloning baseline) | 1 | 730 | \$1.21 | \$883 |
| p4d.24xlarge On-Demand (training, avg 4hr/day) | 1 | 120 | \$32.77 | \$3,932 |
| S3 model storage + egress | — | — | — | ~\$150 |
| **Estimated Total** | | | | **~\$6,805/mo** |

Scales proportionally with workspace growth; target is <\$0.003 per TTS character at steady state.

---

## 11. Cross-References

- **ADR-003** — Model Serving Infrastructure: rationale for Triton over TorchServe/vLLM
- **HLD: Infrastructure Architecture** §6 — GPU node group topology and EKS cluster layout
- **TTS LLD** §7 — Triton model ensemble pipeline for FastSpeech2 + HiFi-GAN
- **STT LLD** §6 — Whisper model variants and language detection pre-filter
- **Voice Cloning LLD** §8 — YourTTS-AR speaker embedding pipeline
- **Observability Strategy** (this doc set) — DCGM dashboard specifications
- **CI/CD Pipeline Design** (this doc set) — GPU model deployment pipeline

---

*Document maintained by the Sawt AI Platform Engineering team. For GPU capacity planning or model VRAM estimates, contact the ML Infrastructure squad.*
