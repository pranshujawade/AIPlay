---
sidebar_position: 4
title: "ADR-004: Database Strategy"
---

# ADR-004: Database Strategy (Polyglot Persistence)

| Field | Value |
|-------|-------|
| **Status** | Accepted |
| **Date** | 2026-03-11 |
| **Author** | Data Architecture Team |
| **Deciders** | CTO, VP Engineering, Platform Lead, Data Lead |
| **Consulted** | Backend Team, ML Team, DevOps Team |
| **Informed** | All Engineering Staff |

---

## Context

Sawt AI's platform generates diverse data types with varying access patterns, consistency requirements, and scale characteristics. As we grow from ~1,000 to 10,000+ concurrent users, our data infrastructure must handle:

### Data Types and Requirements

| Data Type | Volume | Access Pattern | Consistency | Query Type |
|-----------|--------|----------------|-------------|------------|
| **Transactional Data** | GBs | OLTP | Strong ACID | Relational joins |
| **Usage Events** | 10K+/sec | High-write | Eventual | Time-series aggregations |
| **Cache Data** | GBs | Sub-ms reads | None | Key-value |
| **Search Data** | TBs | Full-text | Eventual | Text search, filters |
| **Binary Objects** | PBs (projected) | Large blobs | Strong | Object retrieval |
| **Vector Embeddings** | 100M+ vectors | Similarity search | Eventual | ANN queries |

### Specific Use Cases

1. **Transactional Data**: Users, organizations, API keys, voice profiles, agent configurations
2. **Usage Events**: API calls, audio seconds processed, billing events, analytics
3. **Cache**: Rate limit counters, session data, API key lookups
4. **Search**: Voice library discovery (Arabic text search), documentation search
5. **Binary Objects**: Audio files (WAV, MP3), model checkpoints, user uploads
6. **Vector Embeddings**: Voice similarity search, RAG for agent responses

---

## Decision

We will adopt a **Polyglot Persistence** strategy using multiple specialized databases:

| Database | Purpose | AWS Service |
|----------|---------|-------------|
| **PostgreSQL** | Primary transactional database | Amazon Aurora PostgreSQL |
| **DynamoDB** | High-throughput time-series data | Amazon DynamoDB |
| **Redis** | Cache and rate limiting | Amazon ElastiCache for Redis |
| **OpenSearch** | Full-text search | Amazon OpenSearch Service |
| **S3** | Binary object storage | Amazon S3 |
| **pgvector** | Vector embeddings | Aurora PostgreSQL extension |

### Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         Data Layer Architecture                          │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  ┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐     │
│  │   PostgreSQL    │    │    DynamoDB     │    │     Redis       │     │
│  │    (Aurora)     │    │                 │    │  (ElastiCache)  │     │
│  │                 │    │                 │    │                 │     │
│  │ • Users         │    │ • Usage Events  │    │ • Rate Limits   │     │
│  │ • Organizations │    │ • Billing Events│    │ • Sessions      │     │
│  │ • API Keys      │    │ • Metrics       │    │ • API Key Cache │     │
│  │ • Voice Profiles│    │ • Audit Logs    │    │ • Feature Flags │     │
│  │ • Agents        │    │                 │    │                 │     │
│  │ • pgvector ext  │    │ 10K+ writes/sec │    │ Sub-ms latency  │     │
│  └────────┬────────┘    └────────┬────────┘    └────────┬────────┘     │
│           │                      │                      │              │
│           │ ACID                 │ High Write           │ Cache        │
│           ▼                      ▼                      ▼              │
│  ┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐     │
│  │   OpenSearch    │    │       S3        │    │   pgvector      │     │
│  │                 │    │                 │    │  (in Aurora)    │     │
│  │                 │    │                 │    │                 │     │
│  │ • Voice Search  │    │ • Audio Files   │    │ • Voice Embeds  │     │
│  │ • Arabic Text   │    │ • Model Assets  │    │ • RAG Vectors   │     │
│  │ • Doc Search    │    │ • User Uploads  │    │ • Similarity    │     │
│  │ • Analytics     │    │ • Backups       │    │                 │     │
│  │                 │    │ • Logs          │    │ ivfflat/hnsw    │     │
│  │ Arabic Analyzer │    │                 │    │                 │     │
│  └─────────────────┘    └─────────────────┘    └─────────────────┘     │
│                                                                          │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Alternatives Considered

### Option 1: Single PostgreSQL for Everything

| Aspect | Assessment |
|--------|------------|
| **Pros** | Single system to manage, strong consistency, familiar SQL |
| **Cons** | Cannot handle 10K+ writes/sec for events, poor time-series performance, expensive at scale |
| **Verdict** | ❌ Rejected - Doesn't meet scale requirements |

### Option 2: PostgreSQL + MongoDB

| Aspect | Assessment |
|--------|------------|
| **Pros** | Document flexibility for voice profiles, good for unstructured data |
| **Cons** | PostgreSQL JSONB is sufficient, adds operational complexity, another system to learn |
| **Verdict** | ❌ Rejected - Unnecessary with PostgreSQL JSONB |

### Option 3: PostgreSQL + ClickHouse

| Aspect | Assessment |
|--------|------------|
| **Pros** | Excellent for analytics, fast aggregations, columnar storage |
| **Cons** | Adds significant operational burden, overkill for Series A scale |
| **Verdict** | ❌ Rejected - ClickHouse adds ops complexity; DynamoDB sufficient for now |

### Option 4: AlloyDB (Google)

| Aspect | Assessment |
|--------|------------|
| **Pros** | PostgreSQL-compatible, columnar engine for analytics |
| **Cons** | GCP-only, vendor lock-in, migration complexity |
| **Verdict** | ❌ Rejected - AWS-native strategy |

---

## Database Details

### 1. PostgreSQL (Amazon Aurora)

**Purpose**: Primary transactional database

```sql
-- Core schema
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    organization_id UUID REFERENCES organizations(id),
    plan_tier VARCHAR(50) DEFAULT 'free',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE voice_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id),
    name VARCHAR(255) NOT NULL,
    settings JSONB DEFAULT '{}',
    embedding VECTOR(256),  -- pgvector extension
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_voice_profiles_embedding ON voice_profiles
USING ivfflat (embedding vector_cosine_ops)
WITH (lists = 100);
```

**Configuration**:
- **Instance**: Aurora PostgreSQL 15
- **Instance Class**: db.r6g.xlarge (initial), auto-scaling
- **Read Replicas**: 2 for read-heavy workloads
- **Backup**: 35-day retention, cross-region snapshot

### 2. DynamoDB

**Purpose**: High-throughput time-series data (usage events, billing)

```yaml
# DynamoDB Table Configuration
Resources:
  UsageEventsTable:
    Type: AWS::DynamoDB::Table
    Properties:
      TableName: sawt-usage-events
      BillingMode: PAY_PER_REQUEST  # On-demand for variable load
      AttributeDefinitions:
        - AttributeName: pk
          AttributeType: S
        - AttributeName: sk
          AttributeType: S
        - AttributeName: gsi1pk
          AttributeType: S
      KeySchema:
        - AttributeName: pk
          KeyType: HASH
        - AttributeName: sk
          KeyType: RANGE
      GlobalSecondaryIndexes:
        - IndexName: gsi1
          KeySchema:
            - AttributeName: gsi1pk
              KeyType: HASH
            - AttributeName: sk
              KeyType: RANGE
          Projection:
            ProjectionType: ALL
      TimeToLiveSpecification:
        AttributeName: ttl
        Enabled: true
      StreamSpecification:
        StreamViewType: NEW_IMAGE
```

**Access Patterns**:
- `pk=USER#<id>, sk=EVENT#<timestamp>` - User's events
- `gsi1pk=ORG#<id>` - Organization-level aggregations
- TTL for automatic data expiration (90 days raw, aggregated kept)

### 3. Redis (ElastiCache)

**Purpose**: Cache, rate limiting, sessions

```python
# Rate limiting implementation
import redis
from datetime import datetime

redis_client = redis.Redis(
    host='sawt-cache.abc123.cache.amazonaws.com',
    port=6379,
    decode_responses=True
)

def check_rate_limit(api_key: str, tier: str) -> bool:
    """Sliding window rate limit check."""
    limits = {
        'free': 60,      # 60 requests/minute
        'pro': 600,      # 600 requests/minute
        'enterprise': 6000
    }

    limit = limits.get(tier, 60)
    key = f"ratelimit:{api_key}"
    window = 60  # 1 minute

    pipe = redis_client.pipeline()
    now = datetime.utcnow().timestamp()

    # Remove old entries
    pipe.zremrangebyscore(key, 0, now - window)
    # Count current entries
    pipe.zcard(key)
    # Add current request
    pipe.zadd(key, {str(now): now})
    # Set expiry
    pipe.expire(key, window)

    _, current_count, _, _ = pipe.execute()

    return current_count < limit
```

**Configuration**:
- **Cluster Mode**: Enabled (sharding)
- **Node Type**: cache.r6g.large
- **Shards**: 2 (initial)
- **Replicas**: 1 per shard

### 4. OpenSearch

**Purpose**: Full-text search with Arabic language support

```json
// Index mapping with Arabic analyzer
{
  "mappings": {
    "properties": {
      "name": {
        "type": "text",
        "analyzer": "arabic",
        "fields": {
          "keyword": {
            "type": "keyword"
          }
        }
      },
      "description": {
        "type": "text",
        "analyzer": "arabic"
      },
      "tags": {
        "type": "keyword"
      },
      "language": {
        "type": "keyword"
      },
      "accent": {
        "type": "keyword"
      },
      "gender": {
        "type": "keyword"
      },
      "created_at": {
        "type": "date"
      }
    }
  },
  "settings": {
    "analysis": {
      "analyzer": {
        "arabic": {
          "tokenizer": "standard",
          "filter": [
            "lowercase",
            "arabic_normalization",
            "arabic_stemmer"
          ]
        }
      }
    }
  }
}
```

**Search Query Example**:
```json
{
  "query": {
    "bool": {
      "must": [
        {
          "multi_match": {
            "query": "صوت نسائي خليجي",
            "fields": ["name^3", "description"],
            "type": "best_fields"
          }
        }
      ],
      "filter": [
        { "term": { "language": "ar" } },
        { "term": { "gender": "female" } },
        { "term": { "accent": "gulf" } }
      ]
    }
  }
}
```

### 5. S3

**Purpose**: Binary object storage

```yaml
# S3 Bucket Configuration
Resources:
  AudioFilesBucket:
    Type: AWS::S3::Bucket
    Properties:
      BucketName: sawt-ai-audio-files
      LifecycleConfiguration:
        Rules:
          - Id: TransitionToIA
            Status: Enabled
            Transition:
              StorageClass: STANDARD_IA
              TransitionInDays: 30
          - Id: TransitionToGlacier
            Status: Enabled
            Transition:
              StorageClass: GLACIER
              TransitionInDays: 90
      CorsConfiguration:
        CorsRules:
          - AllowedHeaders:
              - "*"
            AllowedMethods:
              - GET
              - PUT
              - POST
            AllowedOrigins:
              - "https://console.sawt.ai"
            MaxAge: 3600
```

**Object Organization**:
```
s3://sawt-ai-audio-files/
├── generated/
│   ├── tts/
│   │   └── {user_id}/{voice_id}/{timestamp}_{uuid}.wav
│   ├── sfx/
│   │   └── {user_id}/{timestamp}_{uuid}.wav
│   └── music/
│       └── {user_id}/{timestamp}_{uuid}.wav
├── uploads/
│   ├── voice-cloning/
│   │   └── {user_id}/{timestamp}_{uuid}.wav
│   └── stt/
│       └── {user_id}/{timestamp}_{uuid}.wav
└── models/
    └── shared/
        └── {model_version}/
```

### 6. pgvector (in PostgreSQL)

**Purpose**: Vector embeddings for voice similarity and RAG

```sql
-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- Voice similarity search
CREATE OR REPLACE FUNCTION find_similar_voices(
    query_embedding VECTOR(256),
    match_threshold FLOAT,
    match_count INT
)
RETURNS TABLE (
    id UUID,
    name VARCHAR,
    similarity FLOAT
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        v.id,
        v.name,
        1 - (v.embedding <=> query_embedding) AS similarity
    FROM voice_profiles v
    WHERE 1 - (v.embedding <=> query_embedding) > match_threshold
    ORDER BY v.embedding <=> query_embedding
    LIMIT match_count;
END;
$$ LANGUAGE plpgsql;

-- RAG document embeddings
CREATE TABLE knowledge_base (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    content TEXT NOT NULL,
    embedding VECTOR(1536),
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_kb_embedding ON knowledge_base
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);
```

---

## Why Polyglot Persistence

### 1. Optimal Performance Per Workload

| Database | Optimized For | Our Use Case |
|----------|---------------|--------------|
| PostgreSQL | ACID transactions | User data, billing records |
| DynamoDB | High write throughput | Usage events at 10K+/sec |
| Redis | Sub-millisecond access | Rate limiting, caching |
| OpenSearch | Full-text search | Voice library discovery |
| S3 | Large object storage | Audio files, model assets |
| pgvector | Vector similarity | Voice search, RAG |

### 2. Cost Optimization

| Workload | PostgreSQL Cost | Specialized DB Cost | Savings |
|----------|-----------------|---------------------|---------|
| 10K events/sec | $8,000/mo (oversized) | $1,200/mo (DynamoDB) | 85% |
| Full-text search | $2,000/mo (complex queries) | $400/mo (OpenSearch) | 80% |
| Rate limiting | $500/mo (row contention) | $100/mo (Redis) | 80% |

### 3. Why Not MongoDB

PostgreSQL's JSONB provides sufficient document flexibility:

```sql
-- PostgreSQL JSONB handles document-like data
CREATE TABLE agent_configs (
    id UUID PRIMARY KEY,
    user_id UUID REFERENCES users(id),
    config JSONB NOT NULL
);

-- Query JSONB
SELECT * FROM agent_configs
WHERE config @> '{"voice": {"language": "ar"}}';

-- Index JSONB
CREATE INDEX idx_agent_voice ON agent_configs
USING GIN ((config -> 'voice'));
```

### 4. Why Not ClickHouse

DynamoDB handles our time-series needs at Series A scale:
- 10K writes/sec is well within DynamoDB's capabilities
- On-demand pricing matches our variable load
- Less operational overhead than managing ClickHouse clusters

**Revisit ClickHouse if**:
- We need complex analytical queries
- We exceed 100K events/sec
- We need sub-second analytics dashboards

### 5. Why pgvector vs Dedicated Vector DB

| Factor | pgvector | Pinecone/Weaviate |
|--------|----------|-------------------|
| **Cost** | Included with Aurora | $500-2000/mo additional |
| **Complexity** | One less system | Another service to manage |
| **Performance** | Sufficient for <10M vectors | Better for >100M vectors |
| **Consistency** | ACID with other data | Eventual consistency |

---

## Consequences

### Positive Consequences ✅

| Aspect | Benefit |
|--------|---------|
| **Optimal Performance** | Each database excels at its specific workload |
| **Proven Technology** | Each choice is battle-tested for its niche |
| **AWS Integration** | Native IAM, CloudWatch, backup integration |
| **Scalability** | Each can scale independently based on demand |
| **Cost Efficiency** | Pay only for what each workload needs |
| **Flexibility** | Can swap individual databases without full migration |
| **Arabic Support** | OpenSearch's Arabic analyzer for voice search |

### Negative Consequences ⚠️

| Aspect | Challenge | Mitigation |
|--------|-----------|------------|
| **Operational Complexity** | 5 different storage systems to monitor | Unified observability, runbooks, automation |
| **Expertise Required** | Team needs knowledge across all databases | Training, documentation, hiring specialists |
| **Data Consistency** | Cross-database transactions not possible | Saga pattern, eventual consistency design |
| **Backup Strategy** | Different backup mechanisms per database | Automated backup scripts, cross-region replication |
| **Local Development** | Harder to replicate full stack locally | Docker Compose, cloud dev environments |
| **Query Complexity** | Joins across databases not possible | Denormalization, application-level joins |

### Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| DynamoDB hot partitions | Medium | High | Proper partition key design, DAX cache |
| Redis memory exhaustion | Medium | High | Monitoring, eviction policies, scaling |
| OpenSearch cluster issues | Low | Medium | Managed service, automated snapshots |
| Cross-database inconsistency | Medium | Medium | Saga pattern, idempotent operations |
| pgvector performance degradation | Low | Medium | HNSW indexing, connection pooling |

---

## Data Flow Examples

### TTS Request Flow

```
1. API Request
   ↓
2. Kong Gateway → Redis (rate limit check)
   ↓
3. API Service → PostgreSQL (validate API key, user)
   ↓
4. API Service → DynamoDB (log usage event)
   ↓
5. Triton Inference (generate audio)
   ↓
6. S3 (store generated audio)
   ↓
7. Response to client with S3 URL
```

### Voice Search Flow

```
1. Search Query (Arabic text)
   ↓
2. OpenSearch (full-text search)
   ↓
3. PostgreSQL (fetch full voice details)
   ↓
4. Response with voice profiles
```

### Voice Similarity Flow

```
1. Upload voice sample
   ↓
2. S3 (store sample)
   ↓
3. Embedding Service (generate vector)
   ↓
4. PostgreSQL + pgvector (find similar voices)
   ↓
5. Response with similar voices
```

---

## Related Documents

- [HLD-005: Data Architecture](../02-hld/hld-005-data-architecture.md)
- [ADR-001: Monorepo vs Multi-Repo](./ADR-001-monorepo-vs-multirepo.md)
- [ADR-003: Model Serving Infrastructure](./ADR-003-model-serving-infrastructure.md)
- [AWS Database Services](https://aws.amazon.com/products/databases/)
- [pgvector Documentation](https://github.com/pgvector/pgvector)

---

## Decision Log

| Date | Event |
|------|-------|
| 2026-03-11 | Decision to adopt polyglot persistence strategy |
| 2026-03-11 | Selected PostgreSQL (Aurora) as primary database |
| 2026-03-11 | Selected DynamoDB for time-series data |
| 2026-03-11 | Selected Redis for caching |
| 2026-03-11 | Selected OpenSearch for search |
| 2026-03-11 | Selected S3 for object storage |
| 2026-03-11 | Selected pgvector for vector storage |

---

## Notes

This decision should be revisited if:
- Operational overhead becomes unacceptable
- Any single database becomes a bottleneck
- A unified database (e.g., CockroachDB, YugabyteDB) matures sufficiently
- Costs exceed budget despite optimization

Consider consolidating if team size grows beyond 50 engineers and operational complexity becomes a primary concern.
