---
sidebar_position: 3
title: "ADR-003: Model Serving Infrastructure"
---

# ADR-003: Model Serving Infrastructure

| Field | Value |
|-------|-------|
| **Status** | Accepted |
| **Date** | 2026-03-11 |
| **Author** | ML Platform Team |
| **Deciders** | CTO, VP Engineering, ML Lead, Platform Lead |
| **Consulted** | ML Engineers, DevOps Team, Backend Team |
| **Informed** | All Engineering Staff |

---

## Context

Sawt AI's core value proposition relies on serving multiple AI audio models with low latency and high throughput. Our model portfolio includes:

| Model Type | Description | Latency Requirement |
|------------|-------------|---------------------|
| **TTS (Text-to-Speech)** | Arabic TTS with voice cloning | <200ms TTFB (Time to First Byte) |
| **STT (Speech-to-Text)** | Arabic speech recognition | Real-time streaming |
| **Voice Cloning** | Clone voice from samples | <5s for 10s audio |
| **SFX Generation** | Sound effects from text | <3s generation |
| **Music Generation** | Background music creation | <10s for 30s clip |
| **Voice Isolation** | Separate voice from noise | Real-time processing |

### Current Scale & Growth

- **Current**: ~1,000 concurrent users, 100K requests/day
- **Target (Series A)**: 10,000+ concurrent users, 1M+ requests/day
- **GPU Infrastructure**: NVIDIA A10G/L4 GPUs on EKS

### Key Requirements

| Requirement | Priority | Description |
|-------------|----------|-------------|
| **Low Latency** | Critical | <200ms TTFB for streaming TTS |
| **Streaming Support** | Critical | Chunked audio output for real-time playback |
| **Dynamic Batching** | Critical | Batch requests to maximize GPU utilization |
| **Multi-Model Serving** | Critical | Serve multiple models on single GPU |
| **GPU Memory Optimization** | High | Efficient model loading and unloading |
| **Model Versioning** | High | A/B testing, canary deployments |
| **Auto-Scaling** | High | Scale based on queue depth/latency |
| **gRPC + HTTP** | Medium | Support both protocols |

---

## Decision

We will use **NVIDIA Triton Inference Server** as our primary production serving infrastructure, complemented by **Ray Serve** for experimentation and non-standard models.

### Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         Model Serving Layer                              │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  ┌─────────────────────────────────────────────────────────────────┐   │
│  │                    Triton Inference Server                       │   │
│  │  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────┐ │   │
│  │  │  TTS Model  │  │  STT Model  │  │ Clone Model │  │  SFX    │ │   │
│  │  │  (ONNX)     │  │  (TensorRT) │  │  (PyTorch)  │  │ (ONNX)  │ │   │
│  │  └─────────────┘  └─────────────┘  └─────────────┘  └─────────┘ │   │
│  │                                                                  │   │
│  │  Features: Dynamic Batching │ Multi-Model │ gRPC/HTTP │ GPU Mgmt│   │
│  └─────────────────────────────────────────────────────────────────┘   │
│                              │                                          │
│                              │ Production Traffic                        │
│                              ▼                                          │
│  ┌─────────────────────────────────────────────────────────────────┐   │
│  │                       Ray Serve Cluster                          │   │
│  │  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐  │   │
│  │  │ Experimental│  │  Custom     │  │  Research Models        │  │   │
│  │  │  Models     │  │  Pipelines  │  │  (Rapid Iteration)      │  │   │
│  │  └─────────────┘  └─────────────┘  └─────────────────────────┘  │   │
│  │                                                                  │   │
│  │  Features: Python-Native │ Flexible Deployment │ Auto-Scaling   │   │
│  └─────────────────────────────────────────────────────────────────┘   │
│                              │                                          │
│                              │ Experimentation Traffic                   │
│                              ▼                                          │
│                    ┌─────────────────┐                                  │
│                    │  Model Registry │                                  │
│                    │  (MLflow/S3)    │                                  │
│                    └─────────────────┘                                  │
│                                                                          │
└─────────────────────────────────────────────────────────────────────────┘
```

### Triton Deployment on EKS

```yaml
# triton-deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: triton-inference-server
  namespace: model-serving
spec:
  replicas: 3
  selector:
    matchLabels:
      app: triton
  template:
    metadata:
      labels:
        app: triton
    spec:
      nodeSelector:
        node-type: gpu
      containers:
      - name: triton
        image: nvcr.io/nvidia/tritonserver:24.01-py3
        args:
          - tritonserver
          - --model-repository=s3://sawt-ai-models/triton-repo
          - --model-control-mode=explicit
          - --load-model=tts-arabic
          - --load-model=stt-arabic
          - --load-model=voice-clone
          - --load-model=sfx-generator
          - --strict-model-config=false
          - --http-port=8000
          - --grpc-port=8001
          - --metrics-port=8002
          - --log-verbose=1
        ports:
        - containerPort: 8000
          name: http
        - containerPort: 8001
          name: grpc
        - containerPort: 8002
          name: metrics
        resources:
          limits:
            nvidia.com/gpu: 1
            memory: "32Gi"
            cpu: "8"
          requests:
            nvidia.com/gpu: 1
            memory: "16Gi"
            cpu: "4"
        volumeMounts:
        - name: dshm
          mountPath: /dev/shm
      volumes:
      - name: dshm
        emptyDir:
          medium: Memory
          sizeLimit: 8Gi
```

### Dynamic Batching Configuration

```protobuf
// model_config.pbtxt for TTS model
name: "tts_arabic"
platform: "onnxruntime_onnx"
max_batch_size: 8

dynamic_batching {
  preferred_batch_size: [ 4, 8 ]
  max_queue_delay_microseconds: 100000  # 100ms max wait
  preserve_ordering: false
}

instance_group [
  {
    count: 2
    kind: KIND_GPU
    gpus: [ 0 ]
  }
]

optimization {
  execution_accelerators {
    gpu_execution_accelerator: [
      {
        name: "tensorrt"
        parameters { key: "precision_mode" value: "FP16" }
        parameters { key: "max_workspace_size_bytes" value: "2147483648" }
      }
    ]
  }
}

input [
  {
    name: "text_input"
    data_type: TYPE_STRING
    dims: [ 1 ]
  },
  {
    name: "speaker_embedding"
    data_type: TYPE_FP32
    dims: [ 256 ]
  }
]

output [
  {
    name: "audio_output"
    data_type: TYPE_FP32
    dims: [ -1 ]
  }
]
```

---

## Alternatives Considered

### Detailed Comparison

| Solution | Dynamic Batching | Multi-Model | Streaming | TensorRT | K8s Native | Learning Curve | Verdict |
|----------|------------------|-------------|-----------|----------|------------|----------------|---------|
| **NVIDIA Triton** | ✅ Advanced | ✅ Excellent | ✅ Yes | ✅ Native | ✅ Yes | Medium | ✅ **Primary** |
| **Ray Serve** | ⚠️ Basic | ✅ Yes | ✅ Yes | ⚠️ Manual | ✅ Yes | Low | ✅ **Secondary** |
| **vLLM** | ✅ Yes | ⚠️ Limited | ✅ Yes | ❌ No | ✅ Yes | Low | ❌ Rejected |
| **TorchServe** | ⚠️ Basic | ⚠️ Limited | ⚠️ Partial | ⚠️ Manual | ✅ Yes | Medium | ❌ Rejected |
| **FastAPI + PyTorch** | ❌ Manual | ❌ No | ✅ Yes | ⚠️ Manual | ⚠️ Custom | Low | ❌ Rejected |
| **AWS SageMaker** | ✅ Yes | ⚠️ Limited | ✅ Yes | ✅ Yes | ✅ Yes | Low | ❌ Rejected |

---

## Why NVIDIA Triton for Production

### 1. Multi-Model Serving on Single GPU

Triton can serve multiple models concurrently on a single GPU, maximizing utilization:

```
GPU Memory (24GB A10G):
├─ TTS Model: 4GB
├─ STT Model: 3GB
├─ Voice Clone: 5GB
├─ SFX Model: 2GB
├─ Dynamic Batching Buffers: 4GB
└─ Available for dynamic loading: 6GB
```

This is critical for cost efficiency at our scale.

### 2. Dynamic Batching

Triton's dynamic batcher automatically groups inference requests:

```
Without Batching:          With Dynamic Batching:
┌───┐ ┌───┐ ┌───┐          ┌───────────────┐
│ 1 │ │ 2 │ │ 3 │          │ 1 + 2 + 3 + 4 │
└───┘ └───┘ └───┘          └───────────────┘
  ↓     ↓     ↓                   ↓
 GPU   GPU   GPU                 GPU
 (3x)  (3x)  (3x)              (1x)
```

For TTS, this can improve throughput by 3-4x with minimal latency impact.

### 3. TensorRT Optimization

Triton integrates with TensorRT for maximum GPU performance:

```python
# Convert PyTorch model to TensorRT
import torch
from torch2trt import torch2trt

model = TTSModel().eval().cuda()
x = torch.randn(1, 256).cuda()

# FP16 optimization for 2x speedup
model_trt = torch2trt(model, [x], fp16_mode=True)

# Save for Triton
torch.save(model_trt.state_dict(), "tts_model_trt.pth")
```

### 4. Protocol Flexibility

Triton supports multiple protocols:
- **HTTP/REST**: Simple integration, browser-friendly
- **gRPC**: High-performance internal communication
- **C API**: Embedded applications

```python
# gRPC client for low-latency inference
import tritonclient.grpc as grpcclient

client = grpcclient.InferenceServerClient(url="triton:8001")

# Streaming TTS inference
inputs = [
    grpcclient.InferInput("text_input", [1, 1], "BYTES"),
    grpcclient.InferInput("speaker_embedding", [1, 256], "FP32")
]
inputs[0].set_data_from_numpy(np.array([[text.encode()]], dtype=object))
inputs[1].set_data_from_numpy(speaker_embedding)

response = client.infer("tts_arabic", inputs)
audio = response.as_numpy("audio_output")
```

### 5. Model Ensemble Pipelines

Triton supports composing models into pipelines:

```protobuf
// ensemble_config.pbtxt
name: "tts_with_preprocessing"
platform: "ensemble"
max_batch_size: 8

ensemble_scheduling {
  step [
    {
      model_name: "text_normalizer"
      model_version: -1
      input_map { key: "raw_text" value: "TEXT" }
      output_map { key: "normalized_text" value: "normalized_text" }
    },
    {
      model_name: "tts_arabic"
      model_version: -1
      input_map { key: "text_input" value: "normalized_text" }
      input_map { key: "speaker_embedding" value: "SPEAKER" }
      output_map { key: "audio_output" value: "WAV" }
    }
  ]
}
```

---

## Why Ray Serve as Complement

### Use Cases for Ray Serve

| Scenario | Why Ray Serve |
|----------|---------------|
| **Research Models** | Rapid iteration without model format conversion |
| **Custom Pipelines** | Python-native composition of multiple steps |
| **Non-Standard Models** | Models that don't fit Triton's supported backends |
| **A/B Testing** | Easy traffic splitting between model versions |
| **AutoML Integration** | Native integration with Ray Tune for hyperparameter search |

### Ray Serve Example

```python
# ray_serve_deployment.py
from ray import serve
from starlette.requests import Request
import torch

@serve.deployment(
    num_replicas=2,
    ray_actor_options={"num_gpus": 0.5}
)
class ExperimentalTTSModel:
    def __init__(self):
        self.model = load_experimental_model()

    async def __call__(self, request: Request):
        data = await request.json()
        text = data["text"]

        # Custom preprocessing
        processed = custom_arabic_preprocess(text)

        # Inference
        audio = self.model.generate(processed)

        return {"audio": audio.tolist()}

# Deploy
serve.run(ExperimentalTTSModel.bind(), route_prefix="/experimental/tts")
```

---

## Why Not Other Options

### Why Not vLLM

vLLM is optimized for **Large Language Model text generation**, not audio models:
- PagedAttention optimized for transformer attention patterns in text
- No native support for audio spectrograms/waveforms
- Limited to PyTorch models
- No multi-model serving capabilities

### Why Not TorchServe

- Less mature dynamic batching compared to Triton
- Limited model format support (primarily TorchScript)
- Smaller community for audio model serving
- Fewer optimization options

### Why Not SageMaker Endpoints

- **Vendor lock-in**: Tight coupling to AWS
- **Cost**: 2-3x more expensive than self-managed
- **Customization limits**: Cannot install custom CUDA kernels
- **Scaling delays**: Cold start times of 30-60 seconds

### Why Not FastAPI + PyTorch

- **No dynamic batching**: Must implement manually
- **No GPU memory management**: Risk of OOM errors
- **No model versioning**: Must build custom solution
- **Operational burden**: Custom health checks, metrics, scaling

---

## Consequences

### Positive Consequences ✅

| Aspect | Benefit |
|--------|---------|
| **Performance** | TensorRT + dynamic batching = 3-5x throughput improvement |
| **Cost Efficiency** | Multi-model serving reduces GPU costs by 40-60% |
| **Latency** | <100ms TTFB for TTS with proper optimization |
| **Scalability** | Kubernetes-native horizontal scaling |
| **Flexibility** | Support ONNX, TensorRT, PyTorch, TensorFlow models |
| **Observability** | Built-in Prometheus metrics for GPU utilization, queue depth |
| **Production-Ready** | Battle-tested at scale (NVIDIA, Microsoft, etc.) |
| **Streaming** | Native support for chunked audio output |

### Negative Consequences ⚠️

| Aspect | Challenge | Mitigation |
|--------|-----------|------------|
| **Triton Learning Curve** | Complex configuration (PBTXT files) | Documentation, training, config templates |
| **Model Format Requirements** | Models must be in supported formats | Automated conversion pipelines |
| **GPU Memory Management** | Must carefully plan model placement | Monitoring, automated alerts |
| **Debugging Complexity** | Harder to debug than pure Python | Structured logging, tracing |
| **Two Systems to Maintain** | Both Triton and Ray Serve | Clear ownership, runbooks |

### Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| Triton doesn't support a new model | Medium | High | Fallback to Ray Serve, contribute to Triton |
| GPU OOM in production | Medium | Critical | Memory monitoring, graceful degradation |
| Model loading latency | Medium | Medium | Pre-loading, warm pools |
| TensorRT conversion failures | Medium | Medium | ONNX fallback, validation pipeline |
| Scaling delays | Low | High | HPA with custom metrics, predictive scaling |

---

## Model Repository Structure

```
s3://sawt-ai-models/triton-repo/
├── tts_arabic/
│   ├── 1/
│   │   └── model.onnx
│   ├── config.pbtxt
│   └── labels.txt
├── stt_arabic/
│   ├── 1/
│   │   └── model.plan  # TensorRT engine
│   └── config.pbtxt
├── voice_clone/
│   ├── 1/
│   │   └── model.pt
│   └── config.pbtxt
└── sfx_generator/
    ├── 1/
    │   └── model.onnx
    └── config.pbtxt
```

---

## Related Documents

- [HLD-004: Model Serving Architecture](../02-hld/hld-004-model-serving.md)
- [ADR-002: API Gateway Selection](./ADR-002-api-gateway-selection.md)
- [ADR-004: Database Strategy](./ADR-004-database-strategy.md)
- [NVIDIA Triton Documentation](https://docs.nvidia.com/deeplearning/triton-inference-server/)
- [Ray Serve Documentation](https://docs.ray.io/en/latest/serve/index.html)

---

## Decision Log

| Date | Event |
|------|-------|
| 2026-03-11 | Decision to use NVIDIA Triton as primary serving infrastructure |
| 2026-03-11 | Decision to use Ray Serve for experimentation and non-standard models |

---

## Notes

This decision should be revisited if:
- Triton's model format requirements become too restrictive
- Ray Serve adds competitive dynamic batching features
- A new serving solution emerges with better audio model support

Consider Triton Enterprise (via NVIDIA AI Enterprise) if enterprise support becomes necessary.
