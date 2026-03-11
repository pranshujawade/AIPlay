---
sidebar_position: 11
title: "ADR-011: Event-Driven Architecture"
---

# ADR-011: Event-Driven Architecture

## Status

**Accepted**

Date: 2026-03-11

## Context

Sawt AI requires asynchronous communication patterns to handle:

**Event Sources:**
- User actions (voice generation, agent conversations, meeting rooms)
- System events (billing cycles, quota enforcement, security alerts)
- External integrations (WorkOS webhooks, Stripe events)
- ML pipeline events (training jobs, inference completions)

**Communication Patterns Needed:**

1. **Point-to-Point (Task Queues)**
   - Webhook delivery (reliable, ordered, retry logic)
   - Audio processing jobs (TTS, STT, dubbing tasks)
   - Voice cloning training jobs (long-running, retry on failure)
   - Usage metering (high volume, batch processing)

2. **Pub/Sub (Event Fan-Out)**
   - Usage events → Billing, Analytics, Monitoring
   - Voice generation completion → Webhooks, Cache invalidation, Search indexing
   - Agent conversation events → Logging, Analytics, Real-time subscriptions
   - Billing events → Email notifications, Slack alerts, CRM updates

**Requirements:**
- Schema validation and evolution
- Event replay capability (debugging, recovery)
- Dead letter queues for failed processing
- Content-based filtering (efficient routing)
- At-least-once delivery semantics
- Message ordering where required
- Cross-service observability

**Scale Projections (Series A):**
- Peak events: 10,000/sec
- Sustained events: 1,000/sec
- Event retention: 30 days
- Services consuming events: 15+

## Decision

**We will use Amazon EventBridge as the primary event bus, Amazon SQS for task queues, and Amazon SNS for fan-out patterns.**

### Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                         Event-Driven Architecture                                │
│                           (AWS EventBridge + SQS + SNS)                          │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                  │
│  ┌─────────────────────────────────────────────────────────────────────────┐    │
│  │                         Event Sources                                    │    │
│  │                                                                          │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  │    │
│  │  │  Control │  │  Audio   │  │  Agent   │  │ External │  │  Temporal│  │    │
│  │  │  Plane   │  │ Services │  │ Platform │  │ Webhooks │  │ Workflows│  │    │
│  │  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────┬─────┘  │    │
│  │       │             │             │             │             │        │    │
│  └───────┼─────────────┼─────────────┼─────────────┼─────────────┼────────┘    │
│          │             │             │             │             │              │
│          └─────────────┴─────────────┴─────────────┴─────────────┘              │
│                                    │                                             │
│                                    ▼                                             │
│  ┌─────────────────────────────────────────────────────────────────────────┐    │
│  │                    Amazon EventBridge (Event Bus)                        │    │
│  │                                                                          │    │
│  │  ┌─────────────────────────────────────────────────────────────────┐   │    │
│  │  │                     Schema Registry                              │   │    │
│  │  │  • CloudEvents 1.0 specification                                 │   │    │
│  │  │  • JSON Schema validation                                        │   │    │
│  │  │  • Schema versioning (v1, v2, etc.)                              │   │    │
│  │  └─────────────────────────────────────────────────────────────────┘   │    │
│  │                                                                          │    │
│  │  ┌─────────────────────────────────────────────────────────────────┐   │    │
│  │  │                     Event Archive                                │   │    │
│  │  │  • 30-day retention                                              │   │    │
│  │  │  • Replay capability                                             │   │    │
│  │  │  • S3 backup for long-term storage                               │   │    │
│  │  └─────────────────────────────────────────────────────────────────┘   │    │
│  │                                                                          │    │
│  │  Event Rules (Content-based filtering):                                  │    │
│  │  • source = "sawt.audio" AND detail-type = "generation.completed"        │    │
│  │  • source = "sawt.billing" AND detail.overage = true                    │    │
│  │  • source = "sawt.agent" AND detail.conversation.ended = true            │    │
│  └─────────────────────────────────────────────────────────────────────────┘    │
│                                    │                                             │
│          ┌─────────────────────────┼─────────────────────────┐                  │
│          │                         │                         │                  │
│          ▼                         ▼                         ▼                  │
│  ┌───────────────┐         ┌───────────────┐         ┌───────────────┐         │
│  │  SQS Queues   │         │  SNS Topics   │         │  EventBridge  │         │
│  │  (Task Queues)│         │  (Fan-Out)    │         │  API Targets  │         │
│  │               │         │               │         │               │         │
│  │ • webhook-dlq │         │ • usage-events│         │ • HTTP        │         │
│  │ • training-jobs│        │ • generation  │         │   endpoints   │         │
│  │ • metering    │         │ • billing     │         │ • Lambda      │         │
│  │   (FIFO)      │         │ • monitoring  │         │ • Step        │         │
│  │               │         │               │         │   Functions   │         │
│  └───────┬───────┘         └───────┬───────┘         └───────────────┘         │
│          │                         │                                             │
│          ▼                         ▼                                             │
│  ┌─────────────────────────────────────────────────────────────────────────┐    │
│  │                         Consumers                                        │    │
│  │                                                                          │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  │    │
│  │  │ Webhook  │  │ Billing  │  │ Analytics│  │  Search  │  │ Monitoring│  │    │
│  │  │ Delivery │  │ Service  │  │ Pipeline │  │  Indexer │  │  (Datadog)│  │    │
│  │  │ Workers  │  │          │  │          │  │          │  │           │  │    │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘  └──────────┘  │    │
│  │                                                                          │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐                 │    │
│  │  │  Email   │  │  Slack   │  │   CRM    │  │ Real-time│                 │    │
│  │  │ Service  │  │  Alerts  │  │ (HubSpot)│  │  WebSocket│                │    │
│  │  │          │  │          │  │          │  │  Gateway  │                 │    │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘                 │    │
│  └─────────────────────────────────────────────────────────────────────────┘    │
│                                                                                  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

### Event Schema (CloudEvents)

All domain events follow the CloudEvents 1.0 specification:

```json
{
  "specversion": "1.0",
  "type": "sawt.audio.generation.completed",
  "source": "sawt.tts-service",
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "time": "2026-03-11T14:30:00Z",
  "datacontenttype": "application/json",
  "data": {
    "workspace_id": "ws_abc123",
    "user_id": "user_def456",
    "generation_id": "gen_xyz789",
    "voice_id": "voice_abc123",
    "text_length": 150,
    "duration_seconds": 12.5,
    "credits_consumed": 25,
    "output_url": "s3://sawt-audio/...",
    "latency_ms": 450
  }
}
```

### Key Event Types

| Event Type | Source | Description | Consumers |
|------------|--------|-------------|-----------|
| `generation.requested` | Audio Services | User requested audio generation | Metering, Rate Limiter |
| `generation.completed` | Audio Services | Audio successfully generated | Webhooks, Search, Analytics |
| `generation.failed` | Audio Services | Generation failed | Alerts, Retry Logic |
| `voice.created` | Voice Service | New voice created | Search Indexer, Analytics |
| `voice.cloned` | Cloning Service | Voice cloning finished | Email, Webhooks |
| `agent.conversation.started` | Agent Platform | Conversation began | Billing, Monitoring |
| `agent.conversation.ended` | Agent Platform | Conversation finished | Analytics, Billing |
| `meeting.started` | Meeting Service | Meeting began | Notifications |
| `meeting.ended` | Meeting Service | Meeting finished | Recording Processing |
| `usage.credits.consumed` | Control Plane | Credits deducted | Billing, Alerts |
| `billing.overage.detected` | Billing Service | Quota exceeded | Email, Slack, Sales |
| `webhook.delivered` | Webhook Service | Webhook sent successfully | Monitoring |
| `webhook.failed` | Webhook Service | Webhook delivery failed | DLQ, Alerts |

### SQS Queue Configuration

| Queue | Type | Purpose | DLQ | Retention |
|-------|------|---------|-----|-----------|
| `webhook-delivery` | Standard | Reliable webhook delivery | Yes | 14 days |
| `training-jobs` | FIFO | Voice cloning training | Yes | 7 days |
| `usage-metering` | FIFO | Ordered usage events | Yes | 3 days |
| `email-notifications` | Standard | Async email sending | Yes | 4 days |
| `search-indexing` | Standard | Elasticsearch updates | No | 1 day |

### SNS Topic Configuration

| Topic | Subscribers | Filtering |
|-------|-------------|-----------|
| `usage-events` | Billing, Analytics, Monitoring | By event type |
| `generation-events` | Webhooks, Cache, Search | By workspace |
| `billing-events` | Email, Slack, CRM | By severity |
| `monitoring-events` | Datadog, PagerDuty | By alert level |

## Consequences

### Positive Consequences

1. **Serverless Operations**
   - No infrastructure to manage (EventBridge, SQS, SNS are fully managed)
   - Automatic scaling with event volume
   - No capacity planning for event bus
   - Built-in high availability across AZs

2. **Schema Registry & Validation**
   - Enforced event schemas prevent breaking changes
   - Schema evolution support (backward compatibility)
   - Discovery portal for event documentation
   - Code generation from schemas

3. **Event Replay Capability**
   - Debug production issues by replaying events
   - Recover from consumer failures
   - Backfill new consumers with historical data
   - Test consumers with production event patterns

4. **Content-Based Filtering**
   - Efficient routing (consumers only receive relevant events)
   - Reduce consumer load and costs
   - Complex filtering rules without code
   - Pattern matching on event content

5. **Native AWS Integration**
   - Direct Lambda invocation from EventBridge
   - SQS → Lambda polling
   - SNS → SQS → Lambda patterns
   - CloudWatch metrics and alarms built-in
   - IAM integration for security

6. **Cost Efficiency at Scale**
   - Pay-per-use pricing model
   - No idle capacity costs
   - Efficient for 1,000-100,000 events/sec range
   - Free tier covers development

### Negative Consequences

1. **AWS Vendor Lock-in**
   - EventBridge is AWS-specific
   - Event schema format tied to AWS
   - Migration to other clouds requires significant rework
   - **Mitigation**: Abstract event publishing behind internal SDK

2. **EventBridge Latency**
   - Cross-account/event bus latency: ~500ms
   - Not suitable for real-time (<100ms) use cases
   - **Mitigation**: Use direct service calls for real-time, events for async

3. **Limited Stream Processing**
   - No built-in stream processing (unlike Kafka)
   - Cannot do windowed aggregations
   - No exactly-once semantics
   - **Mitigation**: Use Kinesis for stream processing needs, or process in consumers

4. **Quota Limits**
   - EventBridge: 10,000 events/sec per region (soft limit)
   - SQS: 300 messages/sec per queue (FIFO), nearly unlimited (Standard)
   - **Mitigation**: Request limit increases, shard across regions if needed

5. **Debugging Complexity**
   - Distributed tracing across events is harder
   - Event ordering issues can be subtle
   - Dead letter queue management required

### Comparison with Alternatives

| Criteria | EventBridge + SQS + SNS | Apache Kafka (MSK) | RabbitMQ | NATS | Redis Streams |
|----------|------------------------|-------------------|----------|------|---------------|
| **Operational Overhead** | None | High (cluster management) | Medium | Low | Low |
| **Throughput** | 10K-100K/sec | 1M+/sec | 50K/sec | 100K/sec | 100K/sec |
| **Latency** | ~500ms | <10ms | <1ms | <1ms | <5ms |
| **Stream Processing** | Limited (Kinesis) | Excellent (Kafka Streams) | Limited | Limited | Limited |
| **Schema Registry** | Built-in | Confluent/Apicurio | None | None | None |
| **Replay Capability** | Yes (archive) | Yes | No | No | Limited |
| **AWS Integration** | Native | Requires connectors | Requires setup | Requires setup | Requires setup |
| **Cost at 10K/sec** | $500-1000/mo | $2000-5000/mo | $500-1000/mo | $200-500/mo | $100-300/mo |
| **Team Expertise Required** | Low | High | Medium | Low | Low |

### Why Not Kafka (MSK)

- **Overkill for current scale**: 10K events/sec is well within EventBridge limits
- **Operational complexity**: Requires Kafka expertise we don't have
- **Infrastructure overhead**: MSK clusters need monitoring, patching, scaling
- **Cost**: 3-5x more expensive at our scale
- **Migration path**: Can migrate to Kafka if we exceed 100K/sec sustained

### Why Not RabbitMQ

- **No schema registry**: Would need to build or integrate separately
- **No native replay**: Harder to debug and recover
- **Operational burden**: Self-managed or AWS MQ (expensive)
- **Less cloud-native**: Doesn't integrate as well with Lambda, Step Functions

### Why Not NATS

- **Emerging ecosystem**: Smaller community, fewer integrations
- **No managed AWS service**: Would need to self-manage or use third-party
- **No schema registry**: Would need separate solution
- **Good for future**: Revisit if we need ultra-low latency messaging

## Related Decisions

- [ADR-009: Identity and Authentication](./ADR-009-identity-and-auth.md) - WorkOS webhook events
- [ADR-010: Service Granularity](./ADR-010-service-granularity.md) - Service communication patterns
- [ADR-012: Workflow Orchestration](./ADR-012-workflow-orchestration.md) - Temporal event sourcing

## References

- [CloudEvents Specification](https://cloudevents.io/)
- [Amazon EventBridge Documentation](https://docs.aws.amazon.com/eventbridge/)
- [AWS SQS Documentation](https://docs.aws.amazon.com/sqs/)
- [AWS SNS Documentation](https://docs.aws.amazon.com/sns/)
- [Event-Driven Architecture on AWS](https://aws.amazon.com/event-driven-architecture/)
- [Enterprise Integration Patterns](https://www.enterpriseintegrationpatterns.com/) by Hohpe & Woolf

## Notes

- Implement idempotent consumers (at-least-once delivery)
- Set up CloudWatch alarms for DLQ depth
- Document event schemas in internal developer portal
- Schedule quarterly review of event volume vs. EventBridge limits
- Consider Kinesis for real-time stream processing needs (>100ms latency requirement)
