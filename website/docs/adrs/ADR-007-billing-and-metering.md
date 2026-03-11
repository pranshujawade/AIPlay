---
sidebar_position: 7
title: "ADR-007: Billing & Metering"
---

# ADR-007: Billing and Metering Architecture

## Status

**Accepted** | Proposed: 2024-02-01 | Accepted: 2024-02-08

## Context

Sawt AI operates on a credit-based billing model where customers purchase credits upfront and consume them on API calls. This model requires real-time credit balance enforcement to prevent usage beyond purchased limits while maintaining accurate billing records.

### Billing Requirements

| Requirement | Priority | Description |
|-------------|----------|-------------|
| Credit-Based Billing | Must Have | 7 pricing tiers with different credit allocations |
| Real-Time Enforcement | Must Have | Sub-second credit balance checks for rate limiting |
| Overage Billing | Must Have | Automatic billing for usage beyond tier limits |
| Usage Analytics | Must Have | Per-voice, per-API, per-user consumption tracking |
| Payment Processing | Must Have | Subscription management, invoicing, payment collection |
| Reconciliation | Must Have | Daily/weekly reconciliation of usage vs. billing |

### Credit Tiers Structure

| Tier | Monthly Credits | Price | Overage Rate |
|------|----------------|-------|--------------|
| Free | 10,000 | $0 | N/A (hard limit) |
| Starter | 100,000 | $49 | $0.0006/credit |
| Growth | 500,000 | $199 | $0.0005/credit |
| Pro | 2,000,000 | $599 | $0.0004/credit |
| Business | 10,000,000 | $1,999 | $0.0003/credit |
| Enterprise | 50,000,000 | $7,999 | Custom |
| Custom | Variable | Custom | Custom |

### Latency Requirements

| Operation | Target Latency | Criticality |
|-----------|---------------|-------------|
| Credit balance check | < 50ms | Critical (blocks API calls) |
| Usage event ingestion | < 100ms | High (affects real-time dashboard) |
| Billing reconciliation | < 1 hour | Medium (background process) |
| Invoice generation | < 5 minutes | Medium (monthly process) |

## Decision

We will implement a **hybrid billing architecture** combining:

1. **Stripe** for payment processing, subscription management, and invoicing
2. **Custom Metering Service** (DynamoDB-backed) for real-time usage event ingestion
3. **Custom Credit Ledger** (Redis + PostgreSQL) for real-time balance management and authoritative record-keeping

### Architecture Overview

```mermaid
flowchart TB
    subgraph API["API Layer"]
        GW[API Gateway]
        RL[Rate Limiter<br/>Check Credits]
    end

    subgraph Metering["Metering Pipeline"]
        EB[EventBridge]
        LAMBDA[Metering Lambda]
        DDB[(DynamoDB<br/>Usage Events)]
        STREAM[DynamoDB Streams]
    end

    subgraph Ledger["Credit Ledger"]
        REDIS[(Redis<br/>Real-time Balance)]
        PG[(PostgreSQL<br/>Authoritative Ledger)]
    end

    subgraph Billing["Billing"]
        STRIPE[Stripe API]
        WORKER[Billing Worker]
        INVOICE[Invoice Generator]
    end

    subgraph Analytics["Analytics"]
        ATHENA[Athena/QuickSight]
        DASH[Usage Dashboard]
    end

    GW -->|1. Check Credits| RL
    RL -->|Read| REDIS

    GW -->|2. Emit Usage Event| EB
    EB --> LAMBDA
    LAMBDA -->|Write| DDB
    LAMBDA -->|Decrement| REDIS

    DDB --> STREAM
    STREAM -->|Replicate| PG

    WORKER -->|Read| DDB
    WORKER -->|Update| STRIPE
    WORKER -->|Reconcile| PG

    DDB --> ATHENA
    PG --> DASH
```

### Detailed Component Design

#### 1. Stripe (Payment & Subscription Layer)

**Responsibilities:**
- Customer management and authentication
- Subscription lifecycle (create, update, cancel)
- Payment method storage (PCI compliance)
- Invoice generation and delivery
- Payment collection and dunning
- Tax calculation (VAT, sales tax)

**Stripe Objects Mapping:**

| Stripe Object | Sawt AI Concept | Usage |
|---------------|-----------------|-------|
| Customer | Organization/Account | One per customer |
| Subscription | Credit Tier | Monthly billing cycle |
| SubscriptionItem | Credit Allocation | Quantity = credits |
| Invoice | Monthly Bill | Auto-generated |
| UsageRecord | Overage Credits | Reported by billing worker |
| PaymentIntent | One-time Payments | Custom tier purchases |

**Why Stripe:**
- Battle-tested payment infrastructure
- Excellent API and documentation
- Built-in subscription management
- Global tax compliance (Stripe Tax)
- PCI DSS Level 1 compliant
- Supports multiple payment methods

#### 2. Custom Metering Service (DynamoDB)

**Responsibilities:**
- High-throughput usage event ingestion
- Time-series storage of API calls
- Aggregation for billing reconciliation
- Export to analytics (Athena)

**DynamoDB Table Design:**

```yaml
UsageEvents:
  PartitionKey: org_id (String)
  SortKey: event_timestamp#event_id (String)
  Attributes:
    - api_endpoint (String)
    - voice_id (String)
    - user_id (String)
    - credits_consumed (Number)
    - request_size (Number)
    - response_size (Number)
    - duration_ms (Number)
    - region (String)
  TTL: 90 days (for raw events)

AggregatedUsage:
  PartitionKey: org_id#YYYY-MM-DD (String)
  SortKey: api_endpoint (String)
  Attributes:
    - total_credits (Number)
    - total_requests (Number)
    - total_duration_ms (Number)
  TTL: 7 years (for billing records)
```

**Why DynamoDB:**
- Sub-millisecond write latency
- Virtually unlimited throughput (auto-scaling)
- DynamoDB Streams for real-time processing
- TTL for automatic data lifecycle
- Cost-effective for high-volume time-series data
- Native AWS integration

**Why Not Stripe Metering:**
- Stripe's Usage Records API has ~1 hour delay
- Cannot support real-time credit enforcement
- Limited aggregation capabilities
- Higher cost at scale

#### 3. Custom Credit Ledger (Redis + PostgreSQL)

**Redis (Real-Time Layer):**

```
Key: credit_balance:{org_id}
Type: String (Integer)
TTL: 7 days (refreshed on access)

Key: rate_limit:{org_id}
Type: Hash
  - requests_this_minute
  - requests_this_hour
  - last_reset_timestamp
```

**Responsibilities:**
- Sub-10ms credit balance reads
- Atomic decrement operations
- Rate limiting counters
- Session-based credit reservations

**PostgreSQL (Authoritative Layer):**

```sql
-- Credit ledger table
CREATE TABLE credit_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id),
    transaction_type VARCHAR(50) NOT NULL, -- 'purchase', 'usage', 'adjustment'
    credits_delta INTEGER NOT NULL,
    credits_balance INTEGER NOT NULL,
    reference_type VARCHAR(50), -- 'stripe_invoice', 'api_call', 'manual'
    reference_id VARCHAR(255),
    metadata JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_by UUID REFERENCES users(id)
);

-- Indexes for fast queries
CREATE INDEX idx_ledger_org_created ON credit_ledger(org_id, created_at DESC);
CREATE INDEX idx_ledger_reference ON credit_ledger(reference_type, reference_id);

-- Monthly usage summary for reconciliation
CREATE TABLE monthly_usage_summary (
    org_id UUID NOT NULL REFERENCES organizations(id),
    year_month VARCHAR(7) NOT NULL, -- '2024-01'
    tier_credits INTEGER NOT NULL,
    used_credits INTEGER NOT NULL,
    overage_credits INTEGER NOT NULL DEFAULT 0,
    stripe_invoice_id VARCHAR(255),
    reconciled_at TIMESTAMP WITH TIME ZONE,
    PRIMARY KEY (org_id, year_month)
);
```

**Responsibilities:**
- Authoritative record of all credit transactions
- Audit trail for compliance
- Reconciliation with Stripe
- Financial reporting

**Why Dual-Store (Redis + PostgreSQL):**

| Store | Use Case | Latency | Durability |
|-------|----------|---------|------------|
| Redis | Real-time balance checks | < 10ms | Eventual (replicated) |
| PostgreSQL | Authoritative ledger | < 50ms | Strong (ACID) |

### Metering Pipeline Flow

```mermaid
sequenceDiagram
    participant Client as API Client
    participant GW as API Gateway
    participant Redis as Redis
    participant EB as EventBridge
    participant Lambda as Metering Lambda
    participant DDB as DynamoDB
    participant PG as PostgreSQL

    Client->>GW: API Request
    GW->>Redis: GET credit_balance:{org_id}
    Redis-->>GW: 50000 credits

    alt Sufficient Credits
        GW->>GW: Process Request
        GW->>Redis: DECRBY credit_balance:{org_id} 100
        GW->>EB: Emit Usage Event
        GW-->>Client: API Response

        EB->>Lambda: Trigger
        Lambda->>DDB: Write Usage Event
        Lambda->>PG: INSERT credit_ledger
    else Insufficient Credits
        GW-->>Client: 402 Payment Required
    end
```

### Billing Reconciliation Flow

```mermaid
flowchart TB
    subgraph Schedule["Scheduled Job"]
        CRON[CloudWatch Events<br/>Daily at 2 AM UTC]
    end

    subgraph Worker["Billing Worker"]
        FETCH[Fetch Yesterday's Usage<br/>from DynamoDB]
        AGG[Aggregate by Org]
        COMPARE[Compare with Stripe]
        CALC[Calculate Overage]
    end

    subgraph Actions["Actions"]
        REPORT[Report Usage to Stripe]
        INVOICE[Generate Invoice if Overage]
        ALERT[Alert if Discrepancy]
        RECONCILE[Update Reconciliation Table]
    end

    CRON --> FETCH
    FETCH --> AGG
    AGG --> COMPARE
    COMPARE --> CALC
    CALC --> REPORT
    CALC --> INVOICE
    COMPARE -->|Discrepancy| ALERT
    CALC --> RECONCILE
```

## Consequences

### Positive Consequences

1. **Real-Time Credit Enforcement**
   - Sub-50ms balance checks enable seamless API rate limiting
   - Prevents revenue leakage from over-consumption
   - Immediate feedback to users about credit status

2. **Full Control Over Metering Logic**
   - Custom credit calculation per API endpoint
   - Flexible pricing tiers and promotional credits
   - Granular per-voice, per-user analytics

3. **Stripe Reliability for Payments**
   - Industry-leading payment infrastructure
   - Global compliance and tax handling
   - Excellent developer experience for billing operations

4. **Cost Efficiency**
   - DynamoDB scales cost-effectively with usage
   - No per-event metering vendor fees
   - Predictable infrastructure costs

5. **Auditability and Compliance**
   - Complete transaction history in PostgreSQL
   - Reconciliation ensures billing accuracy
   - Supports financial auditing requirements

### Negative Consequences

1. **Custom Metering Maintenance**
   - Engineering team must maintain metering infrastructure
   - DynamoDB capacity planning and optimization required
   - Ongoing operational burden

2. **Reconciliation Complexity**
   - Dual-write consistency between Redis, DynamoDB, and PostgreSQL
   - Potential for temporary inconsistencies
   - Requires robust error handling and retry logic

3. **Dual-Write Consistency Challenges**
   - Redis decrement and DynamoDB write must be atomic
   - Network failures can cause state divergence
   - Requires careful design of idempotent operations

4. **Operational Overhead**
   - Three data stores to monitor and maintain
   - More complex debugging for billing issues
   - Need for specialized expertise across technologies

### Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| Dual-write inconsistency | Medium | High | Idempotent operations; reconciliation job; SAGA pattern for distributed transactions |
| Redis data loss | Low | High | Redis persistence (AOF+RDB); PostgreSQL as source of truth; automatic recovery |
| DynamoDB hot partitions | Medium | Medium | Proper partition key design (org_id); adaptive capacity; on-demand mode |
| Stripe API failures | Low | High | Exponential backoff; dead letter queue; manual reconciliation process |
| Billing discrepancies | Medium | High | Daily reconciliation; automated alerts; monthly audit process |
| Credit overselling | Low | Critical | Atomic decrement in Redis; pessimistic locking for large transactions |

### Consistency Model

```mermaid
flowchart TB
    subgraph Consistency["Consistency Levels"]
        STRONG[Strong Consistency<br/>PostgreSQL]
        EVENTUAL[Eventual Consistency<br/>Redis + DynamoDB]
    end

    subgraph Operations["Operations"]
        READ[Balance Check] -->|Redis| EVENTUAL
        WRITE[Usage Recording] -->|DynamoDB| EVENTUAL
        AUDIT[Financial Audit] -->|PostgreSQL| STRONG
        RECONCILE[Reconciliation] -->|Cross-check| STRONG
    end
```

**Consistency Guarantees:**

| Operation | Primary Store | Consistency | Recovery |
|-----------|--------------|-------------|----------|
| Real-time balance check | Redis | Eventual (< 1s) | Rebuild from PostgreSQL |
| Usage event recording | DynamoDB | Eventual | Replay from EventBridge |
| Financial reporting | PostgreSQL | Strong | Backup/restore |
| Stripe billing | Stripe API | Strong | Reconciliation job |

## Alternatives Considered

### Alternative 1: Stripe Only (Stripe Metering)

**Rejected**: Stripe Metering has ~1 hour delay for usage reporting, making real-time credit enforcement impossible. Would require over-provisioning credits or accepting revenue leakage.

### Alternative 2: Stripe + Amberflo

**Rejected**: Amberflo is a good product but adds vendor dependency and cost. At Series A scale, the benefits don't justify the additional vendor relationship and integration complexity.

### Alternative 3: Stripe + Orb

**Rejected**: Similar to Amberflo, Orb adds cost and vendor dependency. Our custom metering needs are straightforward enough to build in-house.

### Alternative 4: Custom Everything

**Rejected**: Building payment processing from scratch is unnecessary risk. Stripe handles PCI compliance, global tax, and payment methods far better than we could.

## Implementation Checklist

### Phase 1: Foundation (Weeks 1-2)
- [ ] Set up DynamoDB tables with proper indexing
- [ ] Configure Redis cluster with persistence
- [ ] Create PostgreSQL schema for credit ledger
- [ ] Implement basic metering Lambda

### Phase 2: Core Pipeline (Weeks 3-4)
- [ ] Integrate Redis credit balance checks in API Gateway
- [ ] Implement EventBridge event emission
- [ ] Build usage event ingestion pipeline
- [ ] Create credit decrement logic

### Phase 3: Billing Integration (Weeks 5-6)
- [ ] Implement Stripe subscription lifecycle
- [ ] Build billing reconciliation worker
- [ ] Create invoice generation logic
- [ ] Set up overage billing

### Phase 4: Monitoring & Optimization (Weeks 7-8)
- [ ] Build usage dashboards
- [ ] Implement reconciliation alerts
- [ ] Optimize DynamoDB capacity
- [ ] Load test the entire pipeline

## Monitoring and Alerting

| Metric | Threshold | Alert Channel | Response |
|--------|-----------|---------------|----------|
| Credit check latency p99 | > 50ms | PagerDuty | Investigate Redis |
| Metering pipeline lag | > 5 minutes | Slack | Check Lambda concurrency |
| Reconciliation discrepancy | > 0.1% | PagerDuty | Manual investigation |
| Stripe API errors | > 1% | Slack | Check Stripe status |
| Redis memory usage | > 80% | Slack | Scale cluster |
| DynamoDB throttling | > 10/min | PagerDuty | Increase capacity |

## Related Decisions

- ADR-003: API Gateway Architecture
- ADR-009: GPU Inference Scaling Strategy
- ADR-011: Multi-Tenant Data Isolation

## References

- [Stripe Billing Documentation](https://stripe.com/docs/billing)
- [DynamoDB Best Practices](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/best-practices.html)
- [Redis Persistence Documentation](https://redis.io/docs/manual/persistence/)
- [EventBridge Documentation](https://docs.aws.amazon.com/eventbridge/)
- [SAGA Pattern for Distributed Transactions](https://microservices.io/patterns/data/saga.html)
