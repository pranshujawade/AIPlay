---
sidebar_position: 12
title: "ADR-012: Workflow Orchestration"
---

# ADR-012: Workflow Orchestration Engine

## Status

**Accepted**

Date: 2026-03-11

## Context

Sawt AI has several complex, multi-step workflows that require orchestration:

**1. Dubbing Pipeline (Video Localization)**
```
Upload Video → Transcribe (STT) → Translate → Synthesize (TTS) 
    → Align (Forced Alignment) → Mix Audio → Quality Check → Deliver
```
- Duration: 5 minutes to 2 hours depending on video length
- Steps: 7-10 sequential and parallel operations
- Failure modes: Transcription errors, translation quality, alignment drift
- Human-in-the-loop: Translator review, quality approval

**2. Professional Voice Cloning**
```
Upload Samples → Validate Quality → Extract Features → Queue Training 
    → Monitor Progress → Quality Evaluation → Activate Voice
```
- Duration: 30 minutes to 4 hours
- Steps: 6-8 operations with long-running training
- Failure modes: Insufficient samples, poor quality, training divergence
- Human-in-the-loop: Sample approval, quality review

**3. Agent Workflow Execution**
```
Conversation Start → Intent Detection → Tool Selection → Execute Tool 
    → Process Response → Generate Reply → Continue/Transfer/Hangup
```
- Duration: Minutes to hours (entire conversation)
- Steps: Dynamic, based on conversation flow
- State: Conversation context, user memory, agent state
- Failure modes: Tool failures, context overflow, agent confusion

**4. Meeting Room Lifecycle**
```
Create Room → Invite Participants → Join/Leave Management 
    → Recording Start/Stop → Transcription → Summary Generation → Archive
```
- Duration: Minutes to hours
- Steps: Event-driven, concurrent operations
- State: Participant list, audio mixing state, recording state
- Failure modes: Participant join failures, audio issues, recording corruption

**Workflow Requirements:**
- **Durable Execution**: Survive process crashes, retries on failure
- **Long-Running**: Support workflows lasting hours
- **Visibility**: Track progress, view execution history
- **Retry Logic**: Configurable retry policies per step
- **Cancellation**: Graceful cancellation of in-flight workflows
- **Signals/Queries**: External events (pause, resume, progress check)
- **Human-in-the-Loop**: Wait for human approval/input
- **Compensation**: Saga pattern for rollback on failure

## Decision

**We will use Temporal.io as our workflow orchestration engine.**

### Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                      Workflow Orchestration (Temporal)                           │
│                           (AWS EKS Deployment)                                   │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                  │
│  ┌─────────────────────────────────────────────────────────────────────────┐    │
│  │                     Temporal Server (Stateful)                           │    │
│  │                                                                          │    │
│  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌─────────────┐ │    │
│  │  │   Frontend   │  │    History   │  │   Matching   │  │   Worker    │ │    │
│  │  │    Service   │  │    Service   │  │   Service    │  │   Service   │ │    │
│  │  │              │  │              │  │              │  │             │ │    │
│  │  │  • gRPC API  │  │  • Event     │  │  • Task      │  │  • Pollers  │ │    │
│  │  │  • Rate limit│  │    sourcing  │  │    queues    │  │  • Heartbeat│ │    │
│  │  └──────────────┘  └──────────────┘  └──────────────┘  └─────────────┘ │    │
│  │                                                                          │    │
│  │  Persistence: PostgreSQL (primary) + Elasticsearch (visibility)          │    │
│  │                                                                          │    │
│  └─────────────────────────────────────────────────────────────────────────┘    │
│                                    ▲                                             │
│                                    │ gRPC                                        │
│                                    │                                             │
│  ┌─────────────────────────────────┴─────────────────────────────────────────┐    │
│  │                        Workflow Workers (Application)                      │    │
│  │                                                                          │    │
│  │  ┌─────────────────────────────────────────────────────────────────┐    │    │
│  │  │                    Python SDK Workers                            │    │    │
│  │  │                                                                  │    │    │
│  │  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐          │    │    │
│  │  │  │   Dubbing    │  │    Voice     │  │    Agent     │          │    │    │
│  │  │  │   Workflow   │  │   Cloning    │  │   Workflow   │          │    │    │
│  │  │  │    Worker    │  │   Workflow   │  │    Worker    │          │    │    │
│  │  │  │              │  │    Worker    │  │              │          │    │    │
│  │  │  │ Activities:  │  │              │  │ Activities:  │          │    │    │
│  │  │  │ • Transcribe │  │ Activities:  │  │ • Intent     │          │    │    │
│  │  │  │ • Translate  │  │ • Validate   │  │   Detection  │          │    │    │
│  │  │  │ • Synthesize │  │ • Extract    │  │ • Tool Call  │          │    │    │
│  │  │  │ • Align      │  │ • Train      │  │ • Generate   │          │    │    │
│  │  │  │ • Mix        │  │ • Evaluate   │  │ • Transfer   │          │    │    │
│  │  │  └──────────────┘  └──────────────┘  └──────────────┘          │    │    │
│  │  │                                                                  │    │    │
│  │  └─────────────────────────────────────────────────────────────────┘    │    │
│  │                                                                          │    │
│  │  ┌─────────────────────────────────────────────────────────────────┐    │    │
│  │  │                     Go SDK Workers                               │    │    │
│  │  │                                                                  │    │    │
│  │  │  ┌──────────────┐  ┌──────────────┐                            │    │    │
│  │  │  │   Meeting    │  │   Billing    │                            │    │    │
│  │  │  │   Workflow   │  │  Reconciliation│                          │    │    │
│  │  │  │    Worker    │  │    Worker    │                            │    │    │
│  │  │  │              │  │              │                            │    │    │
│  │  │  │ Activities:  │  │ Activities:  │                            │    │    │
│  │  │  │ • Manage     │  │ • Calculate  │                            │    │    │
│  │  │  │   Room       │  │   Usage      │                            │    │    │
│  │  │  │ • Recording  │  │ • Invoice    │                            │    │    │
│  │  │  │ • Transcribe │  │ • Notify     │                            │    │    │
│  │  │  └──────────────┘  └──────────────┘                            │    │    │
│  │  │                                                                  │    │    │
│  │  └─────────────────────────────────────────────────────────────────┘    │    │
│  │                                                                          │    │
│  └─────────────────────────────────────────────────────────────────────────┘    │
│                                                                                  │
│  ┌─────────────────────────────────────────────────────────────────────────┐    │
│  │                         External Services                                │    │
│  │                                                                          │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  │    │
│  │  │   TTS    │  │   STT    │  │ Translation│  │  Email   │  │  Slack   │  │    │
│  │  │ Service  │  │ Service  │  │   API    │  │ Service  │  │  Webhook │  │    │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘  └──────────┘  │    │
│  └─────────────────────────────────────────────────────────────────────────┘    │
│                                                                                  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

### Workflow Definitions

**Dubbing Workflow (Python):**

```python
from temporalio import workflow
from datetime import timedelta

@workflow.defn
class DubbingWorkflow:
    @workflow.run
    async def run(self, input: DubbingInput) -> DubbingResult:
        # Step 1: Transcribe
        transcription = await workflow.execute_activity(
            transcribe_video,
            TranscribeInput(video_url=input.video_url),
            start_to_close_timeout=timedelta(minutes=30),
            retry_policy=RetryPolicy(maximum_attempts=3)
        )
        
        # Step 2: Translate (can parallelize by segment)
        translations = await workflow.execute_activity(
            translate_segments,
            TranslateInput(segments=transcription.segments, target_lang=input.target_lang),
            start_to_close_timeout=timedelta(minutes=10)
        )
        
        # Step 3: Synthesize (parallel)
        audio_segments = []
        for segment in translations:
            audio = await workflow.execute_activity(
                synthesize_speech,
                SynthesizeInput(text=segment.text, voice_id=input.voice_id),
                start_to_close_timeout=timedelta(minutes=5)
            )
            audio_segments.append(audio)
        
        # Step 4: Align
        aligned = await workflow.execute_activity(
            align_audio,
            AlignInput(segments=audio_segments, original=transcription),
            start_to_close_timeout=timedelta(minutes=15)
        )
        
        # Step 5: Mix
        mixed = await workflow.execute_activity(
            mix_audio,
            MixInput(segments=aligned, background=input.keep_background),
            start_to_close_timeout=timedelta(minutes=20)
        )
        
        # Step 6: Quality check (human approval if needed)
        if input.require_approval:
            approval = await workflow.execute_activity(
                request_approval,
                ApprovalInput(preview_url=mixed.preview_url),
                start_to_close_timeout=timedelta(hours=24)
            )
            if not approval.approved:
                raise WorkflowFailure("Dubbing rejected by reviewer")
        
        # Step 7: Deliver
        result = await workflow.execute_activity(
            deliver_dubbing,
            DeliverInput(final_audio=mixed.audio, destination=input.destination),
            start_to_close_timeout=timedelta(minutes=10)
        )
        
        return DubbingResult(output_url=result.url, duration=result.duration)
```

### Key Temporal Features Used

| Feature | Use Case | Implementation |
|---------|----------|----------------|
| **Durable Execution** | Survive worker crashes | Workflow state persisted automatically |
| **Retry Policies** | Handle transient failures | Per-activity retry with exponential backoff |
| **Sagas** | Compensate on failure | Compensation activities for cleanup |
| **Signals** | External events (pause, cancel) | `workflow.signal` for runtime control |
| **Queries** | Check progress | `workflow.query` for real-time status |
| **Timers** | Delayed execution | `workflow.sleep` for scheduling |
| **Child Workflows** | Sub-workflows | Dubbing → Translation sub-workflow |
| **Continue-As-New** | Long-running workflows | Agent conversations split into chunks |
| **Search Attributes** | Find workflows | Query by workspace, user, status |

### Deployment Configuration

```yaml
# Temporal Server (Helm values)
server:
  replicaCount: 2
  
  persistence:
    default:
      driver: "sql"
      sql:
        driver: "postgres12"
        host: "temporal-postgres.cluster-xxx.us-east-1.rds.amazonaws.com"
        port: 5432
        database: "temporal"
    visibility:
      driver: "es"
      elasticsearch:
        host: "temporal-es.us-east-1.es.amazonaws.com"
        port: 443
        scheme: "https"

  frontend:
    service:
      type: ClusterIP
      port: 7233

# Worker Deployment
worker:
  replicaCount: 3
  resources:
    requests:
      memory: "512Mi"
      cpu: "250m"
    limits:
      memory: "1Gi"
      cpu: "500m"
```

## Consequences

### Positive Consequences

1. **Durable Execution**
   - Workflows survive process crashes, restarts, deployments
   - No lost work on worker failures
   - Automatic state recovery
   - Exactly-once execution semantics for activities

2. **Code-First Workflow Definitions**
   - Workflows written in Python/Go (not JSON/YAML)
   - Full IDE support, type checking, testing
   - Version control friendly
   - Easy to understand and modify

3. **Built-in Reliability**
   - Configurable retry policies per activity
   - Automatic timeout handling
   - Dead letter queues for failed workflows
   - Circuit breaker patterns

4. **Visibility & Debugging**
   - Web UI for workflow history
   - Stack traces for failed workflows
   - Search and filter workflows
   - Event history replay for debugging

5. **Signal/Query Capability**
   - Send signals to running workflows (pause, resume, cancel)
   - Query workflow state without affecting execution
   - Human-in-the-loop approvals
   - Real-time progress tracking

6. **Saga Pattern Support**
   - Compensation activities for rollback
   - Transaction-like semantics across services
   - Cleanup on workflow failure

7. **Scalability**
   - Horizontal scaling of workers
   - Efficient task polling
   - Handles thousands of concurrent workflows

8. **Multi-Language Support**
   - Python SDK for ML/AI workflows
   - Go SDK for infrastructure workflows
   - TypeScript, Java, .NET, PHP also available

### Negative Consequences

1. **Infrastructure Complexity**
   - Temporal Server requires PostgreSQL + Elasticsearch
   - Stateful deployment (data persistence critical)
   - Need to manage upgrades and migrations
   - **Mitigation**: Use Temporal Cloud (managed) or robust EKS deployment

2. **Learning Curve**
   - New paradigm for developers (workflow vs. traditional async)
   - Deterministic workflow constraints (no random, no time.Now())
   - Understanding event sourcing model
   - **Mitigation**: Training, documentation, code reviews

3. **Operational Overhead**
   - Monitor Temporal Server health
   - Tune worker pool sizes
   - Manage persistence storage growth
   - **Mitigation**: Terraform modules, runbooks, alerting

4. **Vendor Dependency**
   - Temporal is critical infrastructure
   - Migration away would be significant effort
   - **Mitigation**: Abstract workflow definitions, keep activities simple

5. **Cost**
   - Temporal Cloud: ~$500-2000/month at our scale
   - Self-hosted: EKS nodes + RDS + ES costs
   - **Mitigation**: Start with self-hosted, evaluate Cloud at scale

### Comparison with Alternatives

| Criteria | Temporal | AWS Step Functions | Apache Airflow | Custom Queues | Prefect |
|----------|----------|-------------------|----------------|---------------|---------|
| **Workflow Definition** | Code (Python/Go) | JSON/YAML (ASL) | Python (DAGs) | Code | Code (Python) |
| **Durable Execution** | Yes | Yes | No | No | No |
| **Long-Running** | Hours/days | 1 year max | Not designed | Manual | Limited |
| **Developer Experience** | Excellent | Poor | Good | Poor | Good |
| **Local Testing** | Yes | Limited | Yes | Yes | Yes |
| **Visibility UI** | Excellent | Good | Good | None | Good |
| **AWS Integration** | Good | Native | Good | Manual | Good |
| **Learning Curve** | Medium | Low | Low | High | Low |
| **Operational Overhead** | Medium | None | Medium | High | Low |
| **Cost (1000 workflows/day)** | $200-500/mo | $100-300/mo | $100-200/mo | Dev time | $100-200/mo |

### Why Not AWS Step Functions

- **ASL Complexity**: JSON-based state machine definitions are awkward for complex logic
- **Limited Expressiveness**: Hard to implement dynamic branching, loops
- **Testing**: Difficult to test locally, requires AWS
- **Vendor Lock-in**: Tightly coupled to AWS
- **Use Case**: Better for simple, linear workflows
- **Verdict**: Dubbing pipeline has complex branching not suited for Step Functions

### Why Not Apache Airflow

- **Data Pipeline Focus**: Designed for ETL, not real-time orchestration
- **DAG-Based**: Static workflow definitions, not dynamic
- **Higher Latency**: Task polling adds seconds of latency
- **Not Durable**: Task failures require manual intervention
- **Use Case**: Better for scheduled batch jobs
- **Verdict**: Not suitable for real-time agent conversations

### Why Not Custom Queue-Based Orchestration

- **Reinventing the Wheel**: Would need to build durability, retries, visibility
- **Error-Prone**: Complex to get right (state management, recovery)
- **Maintenance Burden**: Ongoing development effort
- **Use Case**: Only if Temporal doesn't meet specific requirements
- **Verdict**: Temporal provides everything we need, custom build is unnecessary risk

### Why Not Prefect

- **Modern Airflow**: Similar limitations (not durable, DAG-based)
- **Smaller Community**: Less mature than Temporal
- **Less Suitable**: Data pipeline focus
- **Verdict**: Good tool, but not for our use case

## Related Decisions

- [ADR-009: Identity and Authentication](./ADR-009-identity-and-auth.md) - User context in workflows
- [ADR-010: Service Granularity](./ADR-010-service-granularity.md) - Services orchestrated by Temporal
- [ADR-011: Event-Driven Architecture](./ADR-011-event-driven-architecture.md) - Events trigger workflows

## References

- [Temporal.io Documentation](https://docs.temporal.io/)
- [Temporal Concepts](https://docs.temporal.io/concepts/)
- [Temporal Python SDK](https://github.com/temporalio/sdk-python)
- [Temporal Go SDK](https://github.com/temporalio/sdk-go)
- [Designing Data-Intensive Applications](https://dataintensive.net/) by Martin Kleppmann (Chapter on workflow systems)
- [Saga Pattern](https://microservices.io/patterns/data/saga.html)

## Notes

- Start with Temporal Cloud trial for evaluation
- Implement workflow versioning strategy from day one
- Set up comprehensive alerting on workflow failures
- Document deterministic workflow constraints for developers
- Plan for workflow archival (old workflows to S3)
- Consider Temporal Cloud for production if self-hosted operational burden is high
