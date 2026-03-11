---
sidebar_position: 10
title: "ADR-010: Service Granularity"
---

# ADR-010: Service Granularity (Modular Monolith + Microservices)

## Status

**Accepted**

Date: 2026-03-11

## Context

Sawt AI is an Arabic-first Voice AI platform with a diverse set of capabilities:

**Control Plane Services (Business Logic):**
- User authentication and authorization
- Workspace/organization management
- Billing and subscription management
- API key management and rate limiting
- Webhook configuration and delivery
- Feature flag management
- Usage metering and quota enforcement

**Audio Services (AI/ML Workloads):**
- Text-to-Speech (TTS) - Neural voice synthesis
- Speech-to-Text (STT) - Arabic transcription
- Voice Cloning - Professional voice creation
- Voice Design - AI voice generation from prompts
- Dubbing - End-to-end video dubbing pipeline
- Sound Effects (SFX) - AI-generated audio effects
- Music Generation - AI music composition
- Voice Changer - Real-time voice modification
- Audio Isolator - Stem separation
- Forced Alignment - Audio-text synchronization

**Agent Platform (Conversational AI):**
- Agent Runtime - Conversation orchestration
- Meeting Room Orchestrator - Multi-participant management
- Knowledge Base Service - RAG and context retrieval

**Infrastructure Constraints:**
- Team size: 10-14 engineers (Series A stage)
- Platform: AWS EKS (Kubernetes)
- GPU requirements: Audio services need NVIDIA GPUs (A10G, A100, L4)
- Scaling patterns: Audio services have bursty, compute-intensive workloads
- Data coupling: Control plane services share significant data relationships

### Scaling Characteristics Analysis

| Service Category | CPU Profile | GPU Required | Scaling Pattern | Latency Requirement |
|-----------------|-------------|--------------|-----------------|---------------------|
| Control Plane | Low-Medium | No | Steady, user-driven | <100ms |
| TTS | Medium | Yes (inference) | Burst, request-based | <500ms |
| STT | High | Yes (inference) | Stream-based | Real-time |
| Voice Cloning | Low | Yes (training) | Batch, long-running | Minutes-hours |
| Dubbing | Medium | Yes (mixed) | Pipeline, async | Minutes-hours |
| Agent Runtime | Medium | Optional | Session-based | Real-time |
| Knowledge Base | Medium | No | Query-based | <1s |

## Decision

**We will adopt a hybrid architecture: Modular Monolith for the Control Plane + Separate Microservices for each Audio Capability + Dedicated Agent Platform.**

### Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              Sawt AI Platform                                    │
│                              (AWS EKS Cluster)                                   │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                  │
│  ┌─────────────────────────────────────────────────────────────────────────┐    │
│  │                         Control Plane Monolith                           │    │
│  │                      (Go or Node.js - Single Deployable)                 │    │
│  │                                                                          │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  │    │
│  │  │   Auth   │  │ Billing  │  │ Workspace│  │ API Key  │  │ Webhook  │  │    │
│  │  │  Module  │  │  Module  │  │  Module  │  │  Module  │  │  Module  │  │    │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘  └──────────┘  │    │
│  │                                                                          │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐                               │    │
│  │  │ Feature  │  │  Usage   │  │  Admin   │                               │    │
│  │  │  Flags   │  │ Metering │  │  Panel   │                               │    │
│  │  └──────────┘  └──────────┘  └──────────┘                               │    │
│  │                                                                          │    │
│  │  Shared Infrastructure:                                                  │    │
│  │  • PostgreSQL (primary database)                                         │    │
│  │  • Redis (caching, sessions)                                             │    │
│  │  • Internal module boundaries (clean architecture)                       │    │
│  └────────────────────────────────┬─────────────────────────────────────────┘    │
│                                   │                                              │
│                                   │ gRPC / HTTP                                  │
│                                   ▼                                              │
│  ┌─────────────────────────────────────────────────────────────────────────┐    │
│  │                      Audio Services (Microservices)                      │    │
│  │                    (Python/FastAPI - Independent Deployments)            │    │
│  │                                                                          │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  │    │
│  │  │   TTS    │  │   STT    │  │  Voice   │  │  Voice   │  │  Dubbing │  │    │
│  │  │ Service  │  │ Service  │  │ Cloning  │  │  Design  │  │ Service  │  │    │
│  │  │ (GPU)    │  │ (GPU)    │  │ (GPU)    │  │  (GPU)   │  │ (GPU)    │  │    │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘  └──────────┘  │    │
│  │                                                                          │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  │    │
│  │  │   SFX    │  │  Music   │  │  Voice   │  │ Isolator │  │ Alignment│  │    │
│  │  │ Service  │  │ Service  │  │ Changer  │  │ Service  │  │ Service  │  │    │
│  │  │ (GPU)    │  │ (GPU)    │  │  (GPU)   │  │  (GPU)   │  │  (CPU)   │  │    │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘  └──────────┘  │    │
│  │                                                                          │    │
│  │  Each service: Independent scaling, own GPU node pool, SQS queue         │    │
│  └─────────────────────────────────────────────────────────────────────────┘    │
│                                                                                  │
│  ┌─────────────────────────────────────────────────────────────────────────┐    │
│  │                        Agent Platform (Separate)                         │    │
│  │                     (Python - Independent Deployment)                    │    │
│  │                                                                          │    │
│  │  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐      │    │
│  │  │  Agent Runtime   │  │ Meeting Room     │  │ Knowledge Base   │      │    │
│  │  │  (WebSocket)     │  │ Orchestrator     │  │ Service (RAG)    │      │    │
│  │  │                  │  │                  │  │                  │      │    │
│  │  │  • Conversation  │  │  • Multi-participant│  • Vector DB     │      │    │
│  │  │  • State machine │  │  • Turn taking   │  │  • Embeddings    │      │    │
│  │  │  • Tool calling  │  │  • Audio mixing  │  │  • Retrieval     │      │    │
│  │  └──────────────────┘  └──────────────────┘  └──────────────────┘      │    │
│  └─────────────────────────────────────────────────────────────────────────┘    │
│                                                                                  │
│  ┌─────────────────────────────────────────────────────────────────────────┐    │
│  │                      Voice Library Service                               │    │
│  │                   (Separate - User-generated content)                    │    │
│  └─────────────────────────────────────────────────────────────────────────┘    │
│                                                                                  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

### Control Plane Monolith Design

**Module Boundaries (Clean Architecture):**

```
control-plane/
├── cmd/
│   └── api/
│       └── main.go                    # Application entry point
├── internal/
│   ├── auth/                          # Authentication module
│   │   ├── handler.go
│   │   ├── service.go
│   │   ├── repository.go
│   │   └── domain/
│   ├── billing/                       # Billing module
│   │   ├── handler.go
│   │   ├── service.go
│   │   ├── repository.go
│   │   ├── stripe/
│   │   └── domain/
│   ├── workspace/                     # Workspace module
│   │   ├── handler.go
│   │   ├── service.go
│   │   ├── repository.go
│   │   └── domain/
│   ├── apikey/                        # API Key module
│   ├── webhook/                       # Webhook module
│   ├── featureflag/                   # Feature flag module
│   ├── usage/                         # Usage metering module
│   └── shared/                        # Shared utilities
│       ├── database/
│       ├── middleware/
│       └── errors/
└── pkg/                               # Public packages
```

**Inter-Module Communication:**
- Internal: Direct function calls within process
- Cross-module: Internal events (in-process) or database transactions
- External services: gRPC/HTTP clients

### Audio Services Design

Each audio service follows a consistent pattern:

```python
# Example: TTS Service Structure
app/
├── main.py                    # FastAPI application
├── config.py                  # Service configuration
├── api/
│   ├── routes.py             # HTTP endpoints
│   ├── models.py             # Pydantic models
│   └── dependencies.py       # FastAPI dependencies
├── services/
│   ├── tts_engine.py         # Core TTS logic
│   ├── model_manager.py      # GPU model lifecycle
│   └── queue_processor.py    # SQS message processing
├── models/
│   └── voice_model.py        # ML model wrappers
├── infrastructure/
│   ├── s3_client.py          # Audio file storage
│   ├── sqs_client.py         # Queue operations
│   └── metrics.py            # Prometheus metrics
└── tests/
```

**Deployment Characteristics:**

| Service | Replicas | GPU per Pod | Node Pool | Auto-scaling |
|---------|----------|-------------|-----------|--------------|
| TTS | 2-20 | 1x A10G | gpu-inference | CPU 60%, GPU 80% |
| STT | 3-30 | 1x A10G | gpu-inference | CPU 50%, GPU 70% |
| Voice Cloning | 1-5 | 1x A100 | gpu-training | Queue depth > 5 |
| Dubbing | 2-10 | 1x A10G | gpu-mixed | Queue depth > 3 |
| SFX | 2-10 | 1x L4 | gpu-inference | CPU 60% |
| Music | 1-5 | 1x A100 | gpu-training | Queue depth > 2 |
| Voice Changer | 2-8 | 1x A10G | gpu-inference | CPU 60% |
| Isolator | 2-8 | 1x A10G | gpu-inference | CPU 60% |
| Alignment | 2-10 | 0 (CPU) | cpu-general | CPU 70% |

## Consequences

### Positive Consequences

1. **Development Velocity (Small Team)**
   - Single codebase for control plane reduces cognitive load
   - Shared database schema changes are atomic
   - Easier refactoring across modules
   - Simpler integration testing
   - Faster onboarding for new engineers

2. **Appropriate Scaling**
   - Control plane scales as single unit (sufficient for business logic)
   - Audio services scale independently based on GPU demand
   - No over-provisioning of expensive GPU resources
   - Burst scaling for viral content moments

3. **Clear Service Boundaries**
   - Audio capabilities are naturally decoupled (different models, different teams)
   - Control plane modules have clear internal interfaces
   - Easy to extract service later if needed

4. **Operational Simplicity**
   - Single deployment for control plane changes
   - Shared observability stack within monolith
   - Consistent deployment pattern for audio services
   - Reduced network complexity (fewer service-to-service calls)

5. **Cost Optimization**
   - GPU nodes only run when audio services need them
   - Control plane runs on cost-effective CPU nodes
   - No unnecessary inter-service networking costs

### Negative Consequences

1. **Monolith Growth Risk**
   - Control plane could become unwieldy over time
   - Risk of tight coupling between modules
   - Database schema changes affect all modules
   - **Mitigation**: Strict module boundaries, code reviews, architecture tests

2. **Deployment Coupling**
   - Control plane modules deploy together (can't deploy auth independently)
   - One module's bug can require full rollback
   - **Mitigation**: Feature flags, comprehensive testing, blue-green deployments

3. **Technology Lock-in per Service**
   - Audio services all use Python (appropriate for ML)
   - Control plane locked into Go/Node choice
   - **Mitigation**: Well-defined service contracts allow future rewrites

4. **Shared Database Risk**
   - Database becomes scaling bottleneck for control plane
   - Schema changes require coordination
   - **Mitigation**: Read replicas, connection pooling, eventual sharding plan

### Comparison with Alternatives

| Approach | Pros | Cons | Verdict |
|----------|------|------|---------|
| **Modular Monolith + Microservices (Chosen)** | Fast dev, right-sized scaling, clear boundaries | Monolith risk, coupled deployments | Best balance |
| **Full Microservices** | Maximum flexibility, independent deploy | Too complex for 10-14 engineers, network overhead, operational burden | Overkill |
| **Single Monolith** | Simplest deployment | Cannot scale audio independently, GPU waste, technology constraints | Insufficient |
| **Monolith + Extract Later** | Start simple, evolve | Risk of never extracting, technical debt | Risky |
| **Service Mesh Everything** | Standardized communication | Massive complexity, team not ready | Premature |

### When to Revisit

**Extract Control Plane Module to Service if:**
- Module team grows to 5+ engineers
- Module has independent scaling requirements
- Module needs different technology stack
- Deployment coupling becomes painful

**Candidate for early extraction:**
- Billing module (if integrating with multiple payment providers)
- Usage metering (if event volume exceeds 100K/sec)

## Related Decisions

- [ADR-009: Identity and Authentication](./ADR-009-identity-and-auth.md) - Auth module in control plane
- [ADR-011: Event-Driven Architecture](./ADR-011-event-driven-architecture.md) - Communication between services
- [ADR-012: Workflow Orchestration](./ADR-012-workflow-orchestration.md) - Dubbing pipeline across services

## References

- [Modular Monolith Architecture](https://www.fluentcpp.com/2021/08/01/the-modular-monolith-architecture/)
| [Building Microservices](https://samnewman.io/books/building_microservices/) by Sam Newman
- [Kubernetes GPU Scheduling](https://kubernetes.io/docs/tasks/manage-gpus/scheduling-gpus/)
- [Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html) by Robert C. Martin
- [AWS EKS Best Practices](https://aws.github.io/aws-eks-best-practices/)

## Notes

- Schedule architecture review at 20 engineers or 50K MAU
- Monitor control plane deployment frequency (if < daily, consider extraction)
- Document module APIs as if they were external services (prepares for future extraction)
