---
sidebar_position: 2
title: "Data Architecture"
---

# Data Architecture

## Overview

Sawt AI's data architecture is designed to handle diverse data types across multiple storage systems, optimized for the specific access patterns and requirements of an Arabic-first Voice AI platform. The architecture prioritizes data isolation, scalability, and compliance with regional data residency requirements.

## Data Storage Strategy

### Storage System Selection Matrix

| Data Type | Primary Store | Secondary Store | Rationale |
|-----------|--------------|-----------------|-----------|
| **Users & Auth** | PostgreSQL | Redis (session cache) | ACID compliance for user data, fast session lookup |
| **Workspaces & Tenancy** | PostgreSQL | - | Strong consistency for tenant isolation |
| **Voices & Voice Samples** | PostgreSQL (metadata) | S3 (audio files) | Relational metadata + blob storage for audio |
| **Agents & Configuration** | PostgreSQL | Redis (runtime config) | Complex relationships, fast config access |
| **Meetings & Conversations** | PostgreSQL | OpenSearch (search) | Transactional data + full-text search |
| **Usage Events & Metering** | DynamoDB | S3 (cold storage) | High write throughput, time-series optimized |
| **Billing & Credits** | PostgreSQL | Redis (credit cache) | Financial data consistency, fast balance checks |
| **Embeddings** | pgvector | - | Vector similarity search for voices and RAG |
| **Search Indexes** | OpenSearch | - | Full-text search, faceted filtering |
| **Audio Files** | S3 | CloudFront CDN | Durable, cost-effective, global distribution |
| **Audit Logs** | DynamoDB | S3 Glacier | Immutable, long-term retention |

### PostgreSQL (Aurora)

**Purpose**: Primary transactional database for all relational data requiring ACID guarantees.

**Data Stored**:
- User accounts and authentication
- Workspace and membership data
- Voice metadata and configurations
- Agent definitions and settings
- Meeting and conversation records
- Billing subscriptions and invoices
- API keys and permissions

**Why Aurora**:
- PostgreSQL compatibility with managed scaling
- Read replicas for query distribution
- Point-in-time recovery
- Multi-AZ availability
- Supports pgvector extension for embeddings

### DynamoDB

**Purpose**: High-throughput, low-latency storage for time-series and event data.

**Data Stored**:
- Usage metering events (API calls, audio generation)
- Audit logs (security events, data access)
- Real-time analytics events
- Webhook delivery logs

**Why DynamoDB**:
- Virtually unlimited write throughput
- Automatic partitioning
- TTL for automatic data expiration
- On-demand capacity for variable workloads

### Redis

**Purpose**: Ephemeral data storage for performance-critical operations.

**Data Stored**:
- User session data
- Rate limit counters
- Credit balance cache
- WebSocket connection state
- Agent runtime configuration cache

**Why Redis**:
- Sub-millisecond latency
- Atomic operations for counters
- Pub/sub for real-time updates
- Configurable TTL for automatic expiration

### OpenSearch

**Purpose**: Full-text search and analytics for searchable content.

**Data Stored**:
- Voice library search index
- Usage log search
- Conversation transcript search
- Agent knowledge base content

**Why OpenSearch**:
- Full-text search with Arabic language support
- Faceted filtering and aggregations
- Near real-time indexing
- Scalable cluster architecture

### S3

**Purpose**: Durable object storage for binary data.

**Data Stored**:
- Generated audio files
- Voice sample uploads
- Model artifacts
- Document uploads for RAG
- Cold storage for archived data

**Why S3**:
- 11 9's durability
- Cost-effective storage classes
- Cross-region replication
- Integration with CloudFront CDN

### pgvector

**Purpose**: Vector storage for similarity search.

**Data Stored**:
- Voice embeddings for similarity matching
- Document embeddings for RAG
- Agent knowledge base vectors

**Why pgvector**:
- Native PostgreSQL integration
- HNSW and IVFFlat indexing
- ACID compliance for embeddings
- No separate vector database needed

## Entity Relationship Diagram

```mermaid
erDiagram
    %% Core Identity & Tenancy
    USER ||--o{ WORKSPACE_MEMBER : belongs_to
    USER ||--o{ WORKSPACE_INVITE : invites
    USER ||--o{ API_KEY : owns
    WORKSPACE ||--o{ WORKSPACE_MEMBER : has_members
    WORKSPACE ||--o{ WORKSPACE_INVITE : has_invites
    WORKSPACE ||--o{ VOICE : owns
    WORKSPACE ||--o{ AGENT : owns
    WORKSPACE ||--o{ MEETING_ROOM : owns
    WORKSPACE ||--o{ CONVERSATION : owns
    WORKSPACE ||--o{ DUBBING_JOB : owns
    WORKSPACE ||--o{ SUBSCRIPTION : has
    WORKSPACE ||--o{ CREDIT_LEDGER : tracks
    WORKSPACE ||--o{ WEBHOOK_ENDPOINT : configures
    WORKSPACE ||--o{ PRONUNCIATION_DICTIONARY : owns
    WORKSPACE ||--o{ PHONE_NUMBER : owns

    %% API Keys
    API_KEY ||--o{ API_KEY_SCOPE : has_scopes

    %% Voice System
    VOICE ||--o{ VOICE_SAMPLE : has_samples
    VOICE ||--o{ VOICE_COLLECTION_VOICE : belongs_to_collections
    VOICE ||--|| VOICE_SHARE_SETTINGS : has_settings
    VOICE_COLLECTION ||--o{ VOICE_COLLECTION_VOICE : contains_voices
    VOICE ||--o{ VOICE_EMBEDDING : has_embeddings

    %% Agent System
    AGENT ||--o{ AGENT_CONFIG : has_configs
    AGENT ||--o{ AGENT_TOOL : has_tools
    AGENT ||--o{ AGENT_KNOWLEDGE_BASE : has_knowledge
    AGENT ||--o{ AGENT_GUARDRAIL : has_guardrails
    AGENT ||--o{ MEETING_ROOM_AGENT : participates_in
    AGENT ||--o{ CONVERSATION : handles

    %% Knowledge Base
    AGENT_KNOWLEDGE_BASE ||--o{ KNOWLEDGE_DOCUMENT : contains
    KNOWLEDGE_DOCUMENT ||--o{ DOCUMENT_CHUNK : has_chunks
    DOCUMENT_CHUNK ||--o{ DOCUMENT_EMBEDDING : has_embeddings

    %% Meeting System
    MEETING_ROOM ||--o{ MEETING_ROOM_AGENT : has_agents
    MEETING_ROOM ||--o{ MEETING_SESSION : hosts
    MEETING_SESSION ||--o{ MEETING_TRANSCRIPT : generates
    MEETING_SESSION ||--o{ MEETING_PARTICIPANT : has_participants
    MEETING_TRANSCRIPT ||--o{ MEETING_TRANSCRIPT_SEGMENT : contains

    %% Conversation System
    CONVERSATION ||--o{ CONVERSATION_MESSAGE : contains
    CONVERSATION_MESSAGE ||--o{ CONVERSATION_TOOL : invokes
    CONVERSATION ||--o{ CONVERSATION_AUDIO : generates

    %% Dubbing System
    DUBBING_JOB ||--o{ DUBBING_JOB_STEP : has_steps
    DUBBING_JOB ||--o{ DUBBED_SEGMENT : produces

    %% Pronunciation
    PRONUNCIATION_DICTIONARY ||--o{ PRONUNCIATION_RULE : contains

    %% Billing
    WORKSPACE ||--o{ INVOICE : receives
    WORKSPACE ||--o{ PAYMENT_METHOD : has
    SUBSCRIPTION ||--o{ INVOICE : generates

    %% Webhooks
    WEBHOOK_ENDPOINT ||--o{ WEBHOOK_DELIVERY : has_deliveries

    %% Phone System
    PHONE_NUMBER ||--o{ PHONE_CALL : receives
    PHONE_CALL ||--o{ CONVERSATION : creates

    USER {
        uuid id PK
        string email UK
        string hashed_password
        string first_name
        string last_name
        string phone
        string avatar_url
        jsonb preferences
        timestamp created_at
        timestamp updated_at
        timestamp last_login_at
        boolean email_verified
        boolean mfa_enabled
        string default_workspace_id FK
    }

    WORKSPACE {
        uuid id PK
        string name
        string slug UK
        string description
        enum tier
        uuid owner_id FK
        jsonb settings
        string region
        timestamp created_at
        timestamp updated_at
        boolean is_active
        jsonb metadata
    }

    WORKSPACE_MEMBER {
        uuid id PK
        uuid workspace_id FK
        uuid user_id FK
        enum role
        timestamp joined_at
        timestamp invited_at
        uuid invited_by_id FK
        jsonb permissions
    }

    WORKSPACE_INVITE {
        uuid id PK
        uuid workspace_id FK
        uuid invited_by_id FK
        string email
        enum role
        string token
        timestamp expires_at
        timestamp accepted_at
        enum status
    }

    API_KEY {
        uuid id PK
        uuid workspace_id FK
        uuid created_by_id FK
        string name
        string key_hash UK
        string key_prefix
        timestamp created_at
        timestamp expires_at
        timestamp last_used_at
        boolean is_active
        jsonb rate_limits
    }

    API_KEY_SCOPE {
        uuid id PK
        uuid api_key_id FK
        string scope
        string resource_type
        uuid resource_id
    }

    VOICE {
        uuid id PK
        uuid workspace_id FK
        string name
        string description
        enum gender
        enum age_group
        string language_code
        string accent
        enum status
        uuid cloned_from_voice_id FK
        jsonb settings
        string preview_url
        timestamp created_at
        timestamp updated_at
    }

    VOICE_SAMPLE {
        uuid id PK
        uuid voice_id FK
        string s3_url
        integer duration_seconds
        integer sample_rate
        string format
        integer file_size_bytes
        boolean is_primary
        jsonb metadata
        timestamp created_at
    }

    VOICE_COLLECTION {
        uuid id PK
        uuid workspace_id FK
        string name
        string description
        boolean is_public
        timestamp created_at
    }

    VOICE_COLLECTION_VOICE {
        uuid voice_collection_id PK,FK
        uuid voice_id PK,FK
        integer display_order
        timestamp added_at
    }

    VOICE_SHARE_SETTINGS {
        uuid voice_id PK,FK
        boolean is_public
        boolean allow_cloning
        string share_token
        timestamp expires_at
        jsonb allowed_workspaces
    }

    VOICE_EMBEDDING {
        uuid id PK
        uuid voice_id FK
        vector embedding
        string model_version
        timestamp created_at
    }

    AGENT {
        uuid id PK
        uuid workspace_id FK
        string name
        string description
        uuid voice_id FK
        enum status
        jsonb personality_config
        jsonb conversation_config
        timestamp created_at
        timestamp updated_at
    }

    AGENT_CONFIG {
        uuid id PK
        uuid agent_id FK
        string key
        jsonb value
        timestamp updated_at
    }

    AGENT_TOOL {
        uuid id PK
        uuid agent_id FK
        string name
        string description
        string tool_type
        jsonb configuration
        boolean is_enabled
        integer timeout_seconds
    }

    AGENT_KNOWLEDGE_BASE {
        uuid id PK
        uuid agent_id FK
        string name
        enum indexing_status
        integer document_count
        timestamp last_indexed_at
        jsonb search_config
    }

    KNOWLEDGE_DOCUMENT {
        uuid id PK
        uuid knowledge_base_id FK
        string title
        string source_url
        string s3_url
        string content_type
        integer file_size_bytes
        enum status
        timestamp created_at
        timestamp processed_at
    }

    DOCUMENT_CHUNK {
        uuid id PK
        uuid document_id FK
        text content
        integer chunk_index
        integer token_count
        jsonb metadata
    }

    DOCUMENT_EMBEDDING {
        uuid id PK
        uuid chunk_id FK
        vector embedding
        string model_version
    }

    AGENT_GUARDRAIL {
        uuid id PK
        uuid agent_id FK
        string guardrail_type
        string pattern
        enum action
        string replacement_text
        boolean is_enabled
        integer priority
    }

    MEETING_ROOM {
        uuid id PK
        uuid workspace_id FK
        string name
        string description
        string room_code UK
        enum status
        jsonb settings
        timestamp created_at
        uuid created_by_id FK
    }

    MEETING_ROOM_AGENT {
        uuid room_id PK,FK
        uuid agent_id PK,FK
        enum role
        jsonb permissions
        boolean is_active
        timestamp added_at
    }

    MEETING_SESSION {
        uuid id PK
        uuid room_id FK
        string session_code
        enum status
        timestamp started_at
        timestamp ended_at
        integer duration_seconds
        integer participant_count
        jsonb metadata
    }

    MEETING_PARTICIPANT {
        uuid id PK
        uuid session_id FK
        uuid user_id FK
        string display_name
        enum participant_type
        timestamp joined_at
        timestamp left_at
        string ip_address
        string user_agent
    }

    MEETING_TRANSCRIPT {
        uuid id PK
        uuid session_id FK
        uuid agent_id FK
        text full_text
        string language_code
        float confidence_score
        timestamp created_at
    }

    MEETING_TRANSCRIPT_SEGMENT {
        uuid id PK
        uuid transcript_id FK
        uuid speaker_id
        enum speaker_type
        text content
        float start_time_seconds
        float end_time_seconds
        float confidence_score
    }

    CONVERSATION {
        uuid id PK
        uuid workspace_id FK
        uuid agent_id FK
        uuid user_id FK
        enum status
        string phone_number FK
        jsonb metadata
        timestamp started_at
        timestamp ended_at
        integer message_count
        float total_cost
    }

    CONVERSATION_MESSAGE {
        uuid id PK
        uuid conversation_id FK
        enum role
        text content
        uuid voice_id FK
        string audio_url
        integer audio_duration_seconds
        jsonb tool_calls
        jsonb metadata
        timestamp created_at
        float latency_ms
    }

    CONVERSATION_TOOL {
        uuid id PK
        uuid message_id FK
        string tool_name
        jsonb parameters
        jsonb result
        boolean success
        integer execution_time_ms
        timestamp executed_at
    }

    CONVERSATION_AUDIO {
        uuid id PK
        uuid conversation_id FK
        uuid message_id FK
        string s3_url
        string format
        integer duration_seconds
        integer file_size_bytes
        timestamp created_at
        timestamp expires_at
    }

    DUBBING_JOB {
        uuid id PK
        uuid workspace_id FK
        string name
        string source_url
        enum status
        string source_language
        string target_language
        uuid target_voice_id FK
        float progress_percent
        timestamp created_at
        timestamp started_at
        timestamp completed_at
        jsonb metadata
    }

    DUBBING_JOB_STEP {
        uuid id PK
        uuid job_id FK
        string step_name
        enum status
        text error_message
        timestamp started_at
        timestamp completed_at
        jsonb metadata
    }

    DUBBED_SEGMENT {
        uuid id PK
        uuid job_id FK
        float start_time_seconds
        float end_time_seconds
        text original_text
        text dubbed_text
        string audio_url
        enum status
    }

    PRONUNCIATION_DICTIONARY {
        uuid id PK
        uuid workspace_id FK
        string name
        string description
        string language_code
        boolean is_default
        timestamp created_at
    }

    PRONUNCIATION_RULE {
        uuid id PK
        uuid dictionary_id FK
        string word_or_phrase
        string phonetic_spelling
        enum rule_type
        integer priority
        boolean case_sensitive
    }

    SUBSCRIPTION {
        uuid id PK
        uuid workspace_id FK
        string stripe_subscription_id UK
        enum plan
        enum status
        timestamp current_period_start
        timestamp current_period_end
        timestamp trial_end
        jsonb metadata
        timestamp created_at
        timestamp canceled_at
    }

    INVOICE {
        uuid id PK
        uuid workspace_id FK
        uuid subscription_id FK
        string stripe_invoice_id UK
        enum status
        decimal amount
        string currency
        timestamp period_start
        timestamp period_end
        timestamp paid_at
        string pdf_url
        jsonb line_items
    }

    PAYMENT_METHOD {
        uuid id PK
        uuid workspace_id FK
        string stripe_payment_method_id
        enum type
        string last_four
        integer expiry_month
        integer expiry_year
        boolean is_default
        timestamp created_at
    }

    CREDIT_LEDGER {
        uuid id PK
        uuid workspace_id FK
        enum transaction_type
        decimal amount
        decimal balance_after
        string description
        uuid reference_id
        string reference_type
        timestamp created_at
    }

    WEBHOOK_ENDPOINT {
        uuid id PK
        uuid workspace_id FK
        string url
        string secret
        jsonb events
        boolean is_active
        timestamp created_at
        timestamp last_delivered_at
    }

    WEBHOOK_DELIVERY {
        uuid id PK
        uuid webhook_id FK
        string event_type
        jsonb payload
        enum status
        integer http_status_code
        text response_body
        integer attempt_count
        timestamp created_at
        timestamp delivered_at
        timestamp next_retry_at
    }

    PHONE_NUMBER {
        uuid id PK
        uuid workspace_id FK
        string phone_number UK
        string provider
        string provider_sid
        enum status
        uuid assigned_agent_id FK
        jsonb configuration
        timestamp purchased_at
        timestamp released_at
    }

    PHONE_CALL {
        uuid id PK
        uuid phone_number_id FK
        string provider_call_sid
        enum direction
        enum status
        string caller_number
        string callee_number
        timestamp started_at
        timestamp ended_at
        integer duration_seconds
        string recording_url
    }
```

## Detailed Table Schemas

### 1. Users Table

```sql
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL UNIQUE,
    hashed_password VARCHAR(255) NOT NULL,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    phone VARCHAR(20),
    avatar_url TEXT,
    preferences JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_login_at TIMESTAMP WITH TIME ZONE,
    email_verified BOOLEAN DEFAULT FALSE,
    mfa_enabled BOOLEAN DEFAULT FALSE,
    mfa_secret_encrypted TEXT,
    default_workspace_id UUID,
    status VARCHAR(20) DEFAULT 'active',
    deleted_at TIMESTAMP WITH TIME ZONE,
    
    CONSTRAINT valid_email CHECK (email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$')
);

-- Indexes
CREATE INDEX idx_users_email ON users(email) WHERE deleted_at IS NULL;
CREATE INDEX idx_users_created_at ON users(created_at);
CREATE INDEX idx_users_status ON users(status) WHERE deleted_at IS NULL;

-- Design Decisions:
-- - UUID PK for global uniqueness and security (non-sequential)
-- - Soft delete with deleted_at for data recovery
-- - JSONB for flexible preferences without schema changes
-- - Encrypted MFA secret (application-level encryption)
```

### 2. Workspaces Table

```sql
CREATE TABLE workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(50) NOT NULL UNIQUE,
    description TEXT,
    tier VARCHAR(20) NOT NULL DEFAULT 'free',
    owner_id UUID NOT NULL REFERENCES users(id),
    settings JSONB DEFAULT '{}',
    region VARCHAR(10) NOT NULL DEFAULT 'us-east-1',
    billing_email VARCHAR(255),
    billing_address JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    is_active BOOLEAN DEFAULT TRUE,
    metadata JSONB DEFAULT '{}',
    deleted_at TIMESTAMP WITH TIME ZONE,
    
    CONSTRAINT valid_slug CHECK (slug ~* '^[a-z0-9-]+$'),
    CONSTRAINT valid_tier CHECK (tier IN ('free', 'starter', 'pro', 'enterprise'))
);

-- Indexes
CREATE INDEX idx_workspaces_slug ON workspaces(slug) WHERE deleted_at IS NULL;
CREATE INDEX idx_workspaces_owner ON workspaces(owner_id);
CREATE INDEX idx_workspaces_region ON workspaces(region);
CREATE INDEX idx_workspaces_tier ON workspaces(tier);

-- Partitioning: Consider hash partitioning by region for multi-region deployments
-- Design Decisions:
-- - slug for URL-friendly workspace identifiers
-- - region field for data residency compliance
-- - JSONB settings for flexible workspace configuration
-- - Separate billing_email for finance team access
```

### 3. Workspace Members Table

```sql
CREATE TABLE workspace_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL DEFAULT 'member',
    joined_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    invited_at TIMESTAMP WITH TIME ZONE,
    invited_by_id UUID REFERENCES users(id),
    permissions JSONB DEFAULT '{}',
    
    UNIQUE(workspace_id, user_id),
    CONSTRAINT valid_role CHECK (role IN ('owner', 'admin', 'member', 'viewer'))
);

-- Indexes
CREATE INDEX idx_workspace_members_workspace ON workspace_members(workspace_id);
CREATE INDEX idx_workspace_members_user ON workspace_members(user_id);
CREATE INDEX idx_workspace_members_role ON workspace_members(workspace_id, role);

-- Row Level Security
ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY workspace_member_isolation ON workspace_members
    USING (workspace_id IN (
        SELECT workspace_id FROM workspace_members 
        WHERE user_id = current_setting('app.current_user_id')::UUID
    ));

-- Design Decisions:
-- - Composite unique constraint prevents duplicate memberships
-- - ON DELETE CASCADE for workspace cleanup
-- - JSONB permissions for fine-grained access control
-- - RLS policy for tenant isolation
```

### 4. Voices Table

```sql
CREATE TABLE voices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    gender VARCHAR(10) CHECK (gender IN ('male', 'female', 'neutral')),
    age_group VARCHAR(20) CHECK (age_group IN ('child', 'young', 'adult', 'senior')),
    language_code VARCHAR(10) NOT NULL DEFAULT 'ar',
    accent VARCHAR(50),
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    cloned_from_voice_id UUID REFERENCES voices(id),
    settings JSONB DEFAULT '{}',
    preview_url TEXT,
    is_cloned BOOLEAN DEFAULT FALSE,
    clone_quality_score FLOAT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_by_id UUID REFERENCES users(id),
    deleted_at TIMESTAMP WITH TIME ZONE,
    
    CONSTRAINT valid_status CHECK (status IN ('active', 'inactive', 'processing', 'error'))
);

-- Indexes
CREATE INDEX idx_voices_workspace ON voices(workspace_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_voices_language ON voices(language_code, accent);
CREATE INDEX idx_voices_status ON voices(status);
CREATE INDEX idx_voices_cloned_from ON voices(cloned_from_voice_id);
CREATE INDEX idx_voices_gin ON voices USING GIN(settings);

-- Full-text search
CREATE INDEX idx_voices_search ON voices 
    USING gin(to_tsvector('arabic', name || ' ' || COALESCE(description, '')));

-- Design Decisions:
-- - workspace_id for tenant isolation
-- - Self-referencing for voice cloning lineage
-- - GIN index on settings for flexible queries
-- - Arabic full-text search configuration
```

### 5. Voice Embeddings Table (pgvector)

```sql
-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE voice_embeddings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voice_id UUID NOT NULL REFERENCES voices(id) ON DELETE CASCADE,
    embedding VECTOR(1536) NOT NULL,  -- OpenAI text-embedding-3-small
    model_version VARCHAR(50) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    
    UNIQUE(voice_id, model_version)
);

-- HNSW index for fast similarity search
CREATE INDEX idx_voice_embeddings_hnsw ON voice_embeddings 
    USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);

-- Query for similar voices
-- SELECT voice_id, 1 - (embedding <=> query_embedding) as similarity
-- FROM voice_embeddings
-- WHERE 1 - (embedding <=> query_embedding) > 0.8
-- ORDER BY embedding <=> query_embedding
-- LIMIT 10;

-- Design Decisions:
-- - 1536 dimensions for OpenAI embeddings
-- - HNSW index for sub-millisecond similarity search
-- - Model version tracking for embedding updates
-- - Cosine similarity for voice characteristics matching
```

### 6. Agents Table

```sql
CREATE TABLE agents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    voice_id UUID REFERENCES voices(id),
    status VARCHAR(20) NOT NULL DEFAULT 'inactive',
    personality_config JSONB DEFAULT '{}',
    conversation_config JSONB DEFAULT '{}',
    system_prompt TEXT,
    welcome_message TEXT,
    max_conversation_duration_minutes INTEGER DEFAULT 60,
    idle_timeout_seconds INTEGER DEFAULT 300,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_by_id UUID REFERENCES users(id),
    deleted_at TIMESTAMP WITH TIME ZONE,
    
    CONSTRAINT valid_status CHECK (status IN ('active', 'inactive', 'draft', 'error'))
);

-- Indexes
CREATE INDEX idx_agents_workspace ON agents(workspace_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_agents_voice ON agents(voice_id);
CREATE INDEX idx_agents_status ON agents(status);
CREATE INDEX idx_agents_gin_personality ON agents USING GIN(personality_config);
CREATE INDEX idx_agents_gin_conversation ON agents USING GIN(conversation_config);

-- Design Decisions:
-- - Separate config JSONB columns for different concerns
-- - Voice reference for consistent agent voice
-- - System prompt stored in TEXT for large prompts
-- - Timeout configurations for resource management
```

### 7. Conversations Table

```sql
CREATE TABLE conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    agent_id UUID NOT NULL REFERENCES agents(id),
    user_id UUID REFERENCES users(id),
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    channel VARCHAR(20) NOT NULL DEFAULT 'web',
    phone_number VARCHAR(20),
    external_session_id VARCHAR(100),
    metadata JSONB DEFAULT '{}',
    started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    ended_at TIMESTAMP WITH TIME ZONE,
    message_count INTEGER DEFAULT 0,
    total_cost DECIMAL(10, 6) DEFAULT 0,
    total_duration_seconds INTEGER,
    customer_satisfaction_score INTEGER,
    language_code VARCHAR(10) DEFAULT 'ar',
    
    CONSTRAINT valid_status CHECK (status IN ('active', 'completed', 'error', 'timeout')),
    CONSTRAINT valid_channel CHECK (channel IN ('web', 'phone', 'api', 'websocket'))
);

-- Indexes
CREATE INDEX idx_conversations_workspace ON conversations(workspace_id);
CREATE INDEX idx_conversations_agent ON conversations(agent_id);
CREATE INDEX idx_conversations_user ON conversations(user_id);
CREATE INDEX idx_conversations_status ON conversations(status);
CREATE INDEX idx_conversations_started_at ON conversations(started_at);
CREATE INDEX idx_conversations_phone ON conversations(phone_number);

-- Partial index for active conversations (frequent query)
CREATE INDEX idx_conversations_active ON conversations(workspace_id, agent_id) 
    WHERE status = 'active';

-- Design Decisions:
-- - workspace_id for tenant isolation
-- - Denormalized message_count for quick stats
-- - Cost tracking for billing integration
-- - Partial index for active conversation queries
```

### 8. Conversation Messages Table

```sql
CREATE TABLE conversation_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL,
    content TEXT NOT NULL,
    voice_id UUID REFERENCES voices(id),
    audio_url TEXT,
    audio_duration_seconds INTEGER,
    audio_format VARCHAR(10),
    audio_file_size_bytes INTEGER,
    tool_calls JSONB,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    latency_ms INTEGER,
    tokens_used INTEGER,
    cost DECIMAL(10, 6),
    
    CONSTRAINT valid_role CHECK (role IN ('system', 'user', 'assistant', 'tool'))
);

-- Indexes
CREATE INDEX idx_messages_conversation ON conversation_messages(conversation_id);
CREATE INDEX idx_messages_created_at ON conversation_messages(created_at);
CREATE INDEX idx_messages_role ON conversation_messages(conversation_id, role);

-- Partitioning strategy: Range partition by created_at for large tables
-- CREATE TABLE conversation_messages_y2024m01 PARTITION OF conversation_messages
--     FOR VALUES FROM ('2024-01-01') TO ('2024-02-01');

-- Design Decisions:
-- - Separate audio metadata for storage optimization
-- - Tool calls stored as JSONB for flexibility
-- - Latency tracking for performance monitoring
-- - Cost tracking per message for granular billing
```

### 9. Usage Events Table (DynamoDB Schema)

```typescript
// DynamoDB Table Schema
{
  TableName: 'usage-events',
  KeySchema: [
    { AttributeName: 'pk', KeyType: 'HASH' },    // Partition key: WORKSPACE#<workspace_id>
    { AttributeName: 'sk', KeyType: 'RANGE' }    // Sort key: EVENT#<timestamp>#<event_id>
  ],
  AttributeDefinitions: [
    { AttributeName: 'pk', AttributeType: 'S' },
    { AttributeName: 'sk', AttributeType: 'S' },
    { AttributeName: 'gsi1pk', AttributeType: 'S' },  // For user queries
    { AttributeName: 'gsi1sk', AttributeType: 'S' },
    { AttributeName: 'gsi2pk', AttributeType: 'S' },  // For event type queries
    { AttributeName: 'gsi2sk', AttributeType: 'S' }
  ],
  GlobalSecondaryIndexes: [
    {
      IndexName: 'user-events-index',
      KeySchema: [
        { AttributeName: 'gsi1pk', KeyType: 'HASH' },   // USER#<user_id>
        { AttributeName: 'gsi1sk', KeyType: 'RANGE' }   // <timestamp>
      ]
    },
    {
      IndexName: 'event-type-index',
      KeySchema: [
        { AttributeName: 'gsi2pk', KeyType: 'HASH' },   // EVENT_TYPE#<type>
        { AttributeName: 'gsi2sk', KeyType: 'RANGE' }   // <timestamp>#<workspace_id>
      ]
    }
  ],
  TimeToLiveSpecification: {
    AttributeName: 'ttl',
    Enabled: true
  }
}

// Item Structure
{
  pk: 'WORKSPACE#ws-123-456',
  sk: 'EVENT#2024-01-15T10:30:00Z#evt-789',
  gsi1pk: 'USER#user-456-789',
  gsi1sk: '2024-01-15T10:30:00Z',
  gsi2pk: 'EVENT_TYPE#tts.generation',
  gsi2sk: '2024-01-15T10:30:00Z#WORKSPACE#ws-123-456',
  
  eventId: 'evt-789',
  workspaceId: 'ws-123-456',
  userId: 'user-456-789',
  eventType: 'tts.generation',
  timestamp: '2024-01-15T10:30:00Z',
  
  // Event-specific data
  resourceId: 'voice-abc-123',
  resourceType: 'voice',
  quantity: 1,
  units: 'character',
  unitCount: 150,
  
  // Cost tracking
  costUsd: 0.0015,
  creditsConsumed: 15,
  
  // Performance metrics
  latencyMs: 245,
  
  // Request context
  apiKeyId: 'key-xyz-789',
  ipAddress: '203.0.113.1',
  userAgent: 'sawt-client/1.0',
  region: 'me-south-1',
  
  // Metadata
  metadata: {
    modelVersion: 'v2.1',
    language: 'ar-SA',
    quality: 'high'
  },
  
  // TTL for automatic expiration (90 days)
  ttl: 1713205800
}
```

### 10. Credit Ledger Table

```sql
CREATE TABLE credit_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id),
    transaction_type VARCHAR(30) NOT NULL,
    amount DECIMAL(12, 2) NOT NULL,
    balance_after DECIMAL(12, 2) NOT NULL,
    description TEXT,
    reference_id UUID,
    reference_type VARCHAR(50),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_by_id UUID REFERENCES users(id),
    
    CONSTRAINT valid_transaction_type CHECK (
        transaction_type IN (
            'purchase', 'usage', 'refund', 'bonus', 
            'adjustment', 'expired', 'subscription_credit'
        )
    ),
    CONSTRAINT non_zero_amount CHECK (amount != 0)
);

-- Indexes
CREATE INDEX idx_credit_ledger_workspace ON credit_ledger(workspace_id);
CREATE INDEX idx_credit_ledger_created_at ON credit_ledger(created_at);
CREATE INDEX idx_credit_ledger_transaction ON credit_ledger(workspace_id, transaction_type);
CREATE INDEX idx_credit_ledger_reference ON credit_ledger(reference_type, reference_id);

-- Running balance calculation
-- SELECT balance_after 
-- FROM credit_ledger 
-- WHERE workspace_id = ? 
-- ORDER BY created_at DESC 
-- LIMIT 1;

-- Design Decisions:
-- - Immutable ledger entries (no updates, only inserts)
-- - Running balance stored for fast current balance queries
-- - Reference fields for traceability to source transactions
-- - Decimal precision for accurate financial calculations
```

## Multi-Tenancy Design

### Row-Level Security (RLS) Implementation

```sql
-- Enable RLS on all tenant tables
ALTER TABLE voices ENABLE ROW LEVEL SECURITY;
ALTER TABLE agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversation_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE dubbing_jobs ENABLE ROW LEVEL SECURITY;

-- Create helper function to get current workspace context
CREATE OR REPLACE FUNCTION get_current_workspace_ids()
RETURNS UUID[] AS $$
BEGIN
    -- Set by application before each query
    RETURN string_to_array(current_setting('app.current_workspace_ids', true), ',')::UUID[];
EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Create RLS policies for workspace isolation
CREATE POLICY workspace_isolation_voices ON voices
    FOR ALL
    USING (workspace_id = ANY(get_current_workspace_ids()));

CREATE POLICY workspace_isolation_agents ON agents
    FOR ALL
    USING (workspace_id = ANY(get_current_workspace_ids()));

CREATE POLICY workspace_isolation_conversations ON conversations
    FOR ALL
    USING (workspace_id = ANY(get_current_workspace_ids()));
```

### Tenant Isolation Patterns

```mermaid
flowchart TB
    subgraph Application["Application Layer"]
        API[API Gateway]
        Auth[Auth Middleware]
        TenantCtx[Tenant Context]
    end
    
    subgraph Database["PostgreSQL"]
        RLS[RLS Policies]
        WorkspaceFilter[workspace_id Filter]
        Data[(Tenant Data)]
    end
    
    subgraph Cache["Redis"]
        TenantCache[Namespaced Cache]
        RateLimit[Tenant Rate Limits]
    end
    
    Request[Incoming Request] --> API
    API --> Auth
    Auth --> TenantCtx
    TenantCtx -->|Set workspace_id| RLS
    TenantCtx -->|Namespace keys| TenantCache
    RLS --> Data
    TenantCache --> RateLimit
```

### Application-Level Tenant Context

```typescript
// Tenant context middleware
interface TenantContext {
  workspaceId: string;
  workspaceIds: string[];  // For cross-workspace queries
  userId: string;
  role: WorkspaceRole;
  region: string;
  permissions: Permission[];
}

// Database query with tenant isolation
class TenantAwareRepository<T> {
  constructor(
    private db: Knex,
    private tableName: string
  ) {}

  async findById(id: string, ctx: TenantContext): Promise<T | null> {
    // RLS handles filtering, but we add explicit check for defense in depth
    return this.db(this.tableName)
      .where({ id, workspace_id: ctx.workspaceId })
      .first();
  }

  async findAll(ctx: TenantContext, filters?: FilterOptions): Promise<T[]> {
    return this.db(this.tableName)
      .whereIn('workspace_id', ctx.workspaceIds)
      .modify((qb) => {
        if (filters) applyFilters(qb, filters);
      });
  }

  async create(data: Partial<T>, ctx: TenantContext): Promise<T> {
    // Force workspace_id from context
    const tenantData = {
      ...data,
      workspace_id: ctx.workspaceId
    };
    
    const [result] = await this.db(this.tableName)
      .insert(tenantData)
      .returning('*');
    
    return result;
  }
}
```

### Data Migration Strategy for Workspace Merges

```typescript
interface WorkspaceMergeStrategy {
  // Phase 1: Pre-merge validation
  validateMerge(sourceWorkspaceId: string, targetWorkspaceId: string): Promise<ValidationResult>;
  
  // Phase 2: Data conflict resolution
  resolveConflicts(conflicts: DataConflict[]): Promise<ResolvedConflict[]>;
  
  // Phase 3: Execute migration
  executeMerge(mergePlan: MergePlan): Promise<MergeResult>;
}

class WorkspaceMerger implements WorkspaceMergeStrategy {
  async validateMerge(sourceId: string, targetId: string): Promise<ValidationResult> {
    const checks = await Promise.all([
      this.checkNameConflicts(sourceId, targetId),
      this.checkResourceLimits(targetId),
      this.checkBillingCompatibility(sourceId, targetId)
    ]);
    
    return {
      valid: checks.every(c => c.valid),
      issues: checks.flatMap(c => c.issues)
    };
  }

  async executeMerge(plan: MergePlan): Promise<MergeResult> {
    return this.db.transaction(async (trx) => {
      // 1. Migrate users (handle duplicates)
      await this.migrateMembers(trx, plan);
      
      // 2. Migrate resources with workspace_id update
      await this.migrateResources(trx, plan);
      
      // 3. Update foreign key references
      await this.updateReferences(trx, plan);
      
      // 4. Aggregate billing data
      await this.mergeBillingData(trx, plan);
      
      // 5. Mark source workspace as merged
      await trx('workspaces')
        .where('id', plan.sourceWorkspaceId)
        .update({
          status: 'merged',
          merged_into_workspace_id: plan.targetWorkspaceId,
          merged_at: new Date()
        });
      
      return { success: true, migratedResources: plan.resourceCounts };
    });
  }
}
```

### Tenant-Aware Query Patterns

```sql
-- Pattern 1: Cross-workspace queries (for admins)
SELECT * FROM conversations
WHERE workspace_id IN (
    SELECT workspace_id FROM workspace_members
    WHERE user_id = current_user_id()
    AND role IN ('owner', 'admin')
);

-- Pattern 2: Workspace-scoped aggregations
SELECT 
    workspace_id,
    DATE_TRUNC('day', created_at) as day,
    COUNT(*) as conversation_count,
    SUM(total_cost) as daily_cost
FROM conversations
WHERE created_at > NOW() - INTERVAL '30 days'
GROUP BY workspace_id, DATE_TRUNC('day', created_at);

-- Pattern 3: Tenant-isolated search with full-text
SELECT * FROM voices
WHERE workspace_id = current_workspace_id()
AND to_tsvector('arabic', name || ' ' || COALESCE(description, '')) 
    @@ plainto_tsquery('arabic', 'search_term');

-- Pattern 4: Multi-tenant rate limiting
WITH user_usage AS (
    SELECT 
        workspace_id,
        COUNT(*) as request_count
    FROM usage_events
    WHERE created_at > NOW() - INTERVAL '1 minute'
    GROUP BY workspace_id
)
SELECT * FROM user_usage
WHERE request_count > (
    SELECT rate_limit_per_minute 
    FROM workspace_settings 
    WHERE workspace_id = user_usage.workspace_id
);
```

## Data Flow Diagrams

### Audio Generation Flow

```mermaid
sequenceDiagram
    autonumber
    participant Client as Client
    participant API as API Gateway
    participant Auth as Auth Service
    participant Rate as Rate Limiter
    participant Credit as Credit Service
    participant TTS as TTS Service
    participant Queue as Generation Queue
    participant Worker as Generation Worker
    participant Model as Voice Model
    participant S3 as S3 Storage
    participant DB as PostgreSQL
    participant Dynamo as DynamoDB
    participant Cache as Redis

    Client->>API: POST /v1/tts/generate
    API->>Auth: Validate API Key
    Auth-->>API: Valid (workspace_id, permissions)
    
    API->>Rate: Check Rate Limit
    Rate->>Cache: INCR rate_limit:ws_123
    Cache-->>Rate: Count: 45/100
    Rate-->>API: Allowed
    
    API->>Credit: Check & Reserve Credits
    Credit->>Cache: GET credit_balance:ws_123
    Cache-->>Credit: 1000 credits
    Credit->>Cache: DECR credit_balance:ws_123 (150 chars)
    Credit-->>API: Reserved 15 credits
    
    API->>DB: Get Voice Config
    DB-->>API: Voice settings
    
    API->>Queue: Queue Generation Job
    Queue-->>API: Job ID: job_456
    API-->>Client: 202 Accepted (job_id)
    
    Worker->>Queue: Poll Job
    Queue-->>Worker: Job: job_456
    
    Worker->>Model: Generate Audio
    Model-->>Worker: Audio Stream
    
    Worker->>S3: Upload Audio File
    S3-->>Worker: s3://audio/abc123.mp3
    
    Worker->>DB: Create Audio Record
    Worker->>Dynamo: Write Usage Event
    Dynamo-->>Worker: Event Recorded
    
    Worker->>Cache: Update Job Status
    
    Client->>API: GET /v1/jobs/job_456
    API->>Cache: Get Job Status
    Cache-->>API: Status: completed, url: s3://...
    API-->>Client: 200 OK (audio_url)
    
    Client->>S3: GET Audio File
    S3-->>Client: Audio Stream
    
    Note over Dynamo: Async: Aggregate usage<br/>for billing dashboard
```

### Usage Metering Flow

```mermaid
sequenceDiagram
    autonumber
    participant API as API Service
    participant Event as Event Collector
    participant Kinesis as Kinesis Stream
    participant Lambda as Aggregation Lambda
    participant Dynamo as DynamoDB
    participant S3 as S3 Cold Storage
    participant Athena as Athena Query
    participant Billing as Billing Service
    participant Cache as Redis

    API->>Event: Record Usage Event
    Event->>Event: Enrich Event<br/>(add metadata, timestamp)
    
    Event->>Kinesis: Put Record
    Kinesis-->>Event: Sequence Number
    
    par Real-time Aggregation
        Lambda->>Kinesis: Consume Records
        Lambda->>Lambda: Aggregate by<br/>workspace + hour
        Lambda->>Dynamo: Write Aggregates
        Dynamo-->>Lambda: Stored
        
        Lambda->>Cache: Update Real-time Stats<br/>EXPIRE 1 hour
    and Cold Storage
        Lambda->>S3: Write Raw Events<br/>Parquet Format
        S3-->>Lambda: Stored
    end
    
    Billing->>Dynamo: Query Usage<br/>(last 30 days)
    Dynamo-->>Billing: Hourly Aggregates
    
    Billing->>Billing: Calculate Charges
    Billing->>Billing: Generate Invoice
    
    Note over Athena: Ad-hoc Analytics Queries<br/>on Historical Data
    
    Analytics->>Athena: Query Usage Trends
    Athena->>S3: Read Parquet Files
    S3-->>Athena: Raw Event Data
    Athena-->>Analytics: Query Results
```

### Voice Cloning Data Flow

```mermaid
sequenceDiagram
    autonumber
    participant User as User
    participant API as API Gateway
    participant Validator as Audio Validator
    participant S3 as S3 Upload
    participant Queue as Processing Queue
    participant Worker as Cloning Worker
    participant Whisper as Whisper Service
    participant Embed as Embedding Service
    participant DB as PostgreSQL
    participant VectorDB as pgvector
    participant Registry as Model Registry

    User->>API: POST /v1/voices/clone
    API->>API: Validate Request
    
    User->>S3: Upload Audio Samples<br/>(presigned URL)
    S3-->>API: Upload Complete
    
    API->>Validator: Validate Audio Quality
    Validator->>Validator: Check Format (WAV/MP3)
    Validator->>Validator: Check Duration (10s-5min)
    Validator->>Validator: Check Sample Rate (≥16kHz)
    Validator->>Whisper: Transcribe Sample
    Whisper-->>Validator: Transcription + Confidence
    
    alt Validation Failed
        Validator-->>API: Validation Errors
        API-->>User: 400 Bad Request
    else Validation Passed
        Validator-->>API: Valid (duration, quality_score)
    end
    
    API->>DB: Create Voice Record<br/>status: processing
    DB-->>API: voice_id: voice_789
    
    API->>Queue: Queue Cloning Job
    API-->>User: 202 Accepted (voice_id)
    
    Worker->>Queue: Poll Job
    Queue-->>Worker: Cloning Job
    
    Worker->>S3: Download Samples
    S3-->>Worker: Audio Files
    
    Worker->>Worker: Preprocess Audio<br/>(noise reduction, normalization)
    
    Worker->>Embed: Generate Voice Embeddings
    Embed-->>Worker: Embedding Vectors
    
    Worker->>VectorDB: Store Embeddings
    VectorDB-->>Worker: Stored
    
    Worker->>Registry: Register Voice Model
    Registry-->>Worker: Model ID
    
    Worker->>DB: Update Voice<br/>status: active<br/>model_id: model_abc
    
    Worker->>S3: Generate Preview Audio
    S3-->>Worker: Preview URL
    
    User->>API: GET /v1/voices/voice_789
    API->>DB: Get Voice
    DB-->>API: Voice (status: active)
    API-->>User: 200 OK (voice details)
```

### Agent Knowledge Base Flow

```mermaid
sequenceDiagram
    autonumber
    participant User as User
    participant API as API Gateway
    participant Parser as Document Parser
    participation Chunker as Text Chunker
    participant Embed as Embedding Service
    participant VectorDB as pgvector
    participant Cache as Redis
    participant Agent as Agent Runtime
    participant LLM as LLM Service

    User->>API: POST /v1/agents/{id}/knowledge
    API->>API: Validate Document
    
    User->>S3: Upload Document<br/>(PDF, DOCX, TXT)
    S3-->>API: Upload Complete
    
    API->>DB: Create Knowledge Document<br/>status: processing
    API-->>User: 202 Accepted
    
    Parser->>S3: Fetch Document
    S3-->>Parser: Document Content
    
    Parser->>Parser: Extract Text<br/>(OCR if needed)
    Parser->>Parser: Language Detection
    Parser->>Parser: Metadata Extraction
    
    Parser->>Chunker: Send Text
    Chunker->>Chunker: Split into Chunks<br/>(~1000 tokens, overlap 200)
    Chunker->>Chunker: Deduplicate
    
    loop For Each Chunk
        Chunker->>Embed: Generate Embedding
        Embed-->>Chunker: Vector (1536d)
        Chunker->>VectorDB: Store Chunk + Embedding
        VectorDB-->>Chunker: Stored
    end
    
    Chunker->>DB: Update Document<br/>status: indexed<br/>chunk_count: N
    
    Note over User,Agent: Runtime Retrieval
    
    User->>Agent: Send Message
    Agent->>Embed: Embed Query
    Embed-->>Agent: Query Vector
    
    Agent->>VectorDB: Similarity Search<br/>Top K=5
    VectorDB-->>Agent: Relevant Chunks
    
    Agent->>Cache: Cache Retrieved Context
    
    Agent->>LLM: Generate Response<br/>(with context)
    LLM-->>Agent: Response
    
    Agent->>User: Response with Citations
```

## Partitioning & Indexing Strategy

### DynamoDB Partition Key Design

```typescript
// Metering Events Table Design
interface MeteringTableDesign {
  // Primary Key Structure
  partitionKey: 'WORKSPACE#{workspace_id}#{YYYY-MM}';  // Hot partition per month
  sortKey: 'EVENT#{timestamp}#{event_id}';
  
  // GSI for time-range queries across workspaces
  gsi1: {
    partitionKey: 'DATE#{YYYY-MM-DD}';
    sortKey: 'WORKSPACE#{workspace_id}#{timestamp}';
  };
  
  // GSI for event type analysis
  gsi2: {
    partitionKey: 'EVENT_TYPE#{event_type}';
    sortKey: 'WORKSPACE#{workspace_id}#{timestamp}';
  };
}

// Partition Key Strategy
const partitionKeyStrategy = {
  // High-cardinality prefix prevents hot partitions
  workspaceMonthly: (workspaceId: string, date: Date) => 
    `WORKSPACE#${workspaceId}#${format(date, 'YYYY-MM')}`,
  
  // For cross-workspace analytics (use sparingly)
  dailyAggregate: (date: Date) => 
    `DATE#${format(date, 'YYYY-MM-DD')}`,
  
  // For event type queries
  eventType: (type: string) => 
    `EVENT_TYPE#${type}`
};

// Write Sharding for High-Volume Workspaces
const shardedPartitionKey = (workspaceId: string, date: Date, shardCount: number = 10) => {
  const shard = hash(workspaceId) % shardCount;
  return `WORKSPACE#${workspaceId}#SHARD#${shard}#${format(date, 'YYYY-MM')}`;
};
```

### PostgreSQL Index Strategy

```sql
-- Core indexes for tenant isolation
CREATE INDEX idx_voices_workspace_active ON voices(workspace_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_agents_workspace_active ON agents(workspace_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_conversations_workspace ON conversations(workspace_id, created_at DESC);

-- Composite indexes for common query patterns
CREATE INDEX idx_conversations_agent_status ON conversations(agent_id, status) 
    WHERE status = 'active';
    
CREATE INDEX idx_messages_conversation_created ON conversation_messages(
    conversation_id, 
    created_at DESC
);

-- Partial indexes for hot data
CREATE INDEX idx_active_api_keys ON api_keys(workspace_id, key_hash) 
    WHERE is_active = TRUE AND (expires_at IS NULL OR expires_at > NOW());

-- GIN indexes for JSONB queries
CREATE INDEX idx_agents_personality_gin ON agents USING GIN(personality_config);
CREATE INDEX idx_usage_metadata_gin ON usage_events USING GIN(metadata);

-- Full-text search indexes
CREATE INDEX idx_voices_fts ON voices 
    USING gin(to_tsvector('arabic', name || ' ' || COALESCE(description, '')));
    
CREATE INDEX idx_agents_fts ON agents 
    USING gin(to_tsvector('arabic', name || ' ' || COALESCE(description, '')));

-- BRIN indexes for time-series data (if partitioning not used)
CREATE INDEX idx_conversations_created_brin ON conversations 
    USING BRIN(created_at) WITH (pages_per_range = 128);

-- Expression indexes for common filters
CREATE INDEX idx_conversations_date ON conversations(
    workspace_id, 
    DATE_TRUNC('day', created_at)
);

-- Covering indexes for common queries
CREATE INDEX idx_voices_covering ON voices(
    workspace_id, 
    status, 
    language_code
) INCLUDE (name, preview_url, created_at);
```

### OpenSearch Index Design

```json
{
  "settings": {
    "number_of_shards": 5,
    "number_of_replicas": 1,
    "analysis": {
      "analyzer": {
        "arabic_voice_analyzer": {
          "tokenizer": "standard",
          "filter": [
            "arabic_normalization",
            "lowercase",
            "arabic_stop",
            "arabic_stemmer"
          ]
        }
      }
    }
  },
  "mappings": {
    "properties": {
      "workspace_id": {
        "type": "keyword"
      },
      "voice_id": {
        "type": "keyword"
      },
      "name": {
        "type": "text",
        "analyzer": "arabic_voice_analyzer",
        "fields": {
          "keyword": {
            "type": "keyword"
          }
        }
      },
      "description": {
        "type": "text",
        "analyzer": "arabic_voice_analyzer"
      },
      "language_code": {
        "type": "keyword"
      },
      "accent": {
        "type": "keyword"
      },
      "gender": {
        "type": "keyword"
      },
      "age_group": {
        "type": "keyword"
      },
      "tags": {
        "type": "keyword"
      },
      "is_public": {
        "type": "boolean"
      },
      "quality_score": {
        "type": "float"
      },
      "created_at": {
        "type": "date"
      },
      "embedding": {
        "type": "dense_vector",
        "dims": 1536,
        "index": true,
        "similarity": "cosine"
      }
    }
  }
}
```

## Data Retention & Lifecycle

### Retention Policy Matrix

| Data Type | Hot Storage | Warm Storage | Cold Storage | Retention Period |
|-----------|-------------|--------------|--------------|------------------|
| **Audio Files** | S3 Standard | S3 IA | S3 Glacier | 30 days default, configurable |
| **Usage Events** | DynamoDB (90d) | S3 Parquet | S3 Glacier | 2 years total |
| **Conversation Audio** | S3 Standard | S3 IA | Deleted | Until user deletion |
| **Meeting Transcripts** | PostgreSQL | S3 | Glacier | Until workspace deletion |
| **Audit Logs** | DynamoDB (90d) | S3 | Glacier | 7 years (compliance) |
| **Error Logs** | CloudWatch | S3 | Glacier | 90 days |
| **Session Data** | Redis | - | - | 24 hours |
| **Credit Ledger** | PostgreSQL | - | S3 Archive | 7 years |

### S3 Lifecycle Policies

```json
{
  "Rules": [
    {
      "ID": "audio-files-lifecycle",
      "Status": "Enabled",
      "Filter": {
        "Prefix": "audio/"
      },
      "Transitions": [
        {
          "Days": 30,
          "StorageClass": "STANDARD_IA"
        },
        {
          "Days": 90,
          "StorageClass": "GLACIER"
        }
      ],
      "Expiration": {
        "Days": 730
      }
    },
    {
      "ID": "conversation-audio-lifecycle",
      "Status": "Enabled",
      "Filter": {
        "Prefix": "conversations/",
        "Tag": {
          "Key": "auto_delete",
          "Value": "true"
        }
      },
      "Expiration": {
        "Days": 30
      }
    },
    {
      "ID": "usage-events-parquet",
      "Status": "Enabled",
      "Filter": {
        "Prefix": "analytics/usage-events/"
      },
      "Transitions": [
        {
          "Days": 90,
          "StorageClass": "GLACIER"
        }
      ]
    }
  ]
}
```

### DynamoDB TTL Configuration

```typescript
// TTL Attributes for automatic expiration
interface DynamoDBTTLConfig {
  usageEvents: {
    ttlAttribute: 'ttl';
    retentionDays: 90;
    // Calculate TTL at write time
    calculateTTL: () => number => 
      Math.floor(Date.now() / 1000) + (90 * 24 * 60 * 60);
  };
  
  auditLogs: {
    ttlAttribute: 'ttl';
    retentionDays: 90;  // Moved to S3 after TTL
    coldStoragePath: 's3://audit-logs/year=${year}/month=${month}/';
  };
  
  sessionData: {
    ttlAttribute: 'expires_at';
    retentionHours: 24;
  };
}

// Lambda for cold storage before TTL deletion
const archiveBeforeTTL = async (event: DynamoDBStreamEvent) => {
  for (const record of event.Records) {
    if (record.eventName === 'REMOVE' && record.dynamodb?.OldImage) {
      const item = unmarshall(record.dynamodb.OldImage);
      
      // Archive to S3 before deletion
      await s3.putObject({
        Bucket: 'sawt-cold-storage',
        Key: `dynamodb-archive/${item.pk}/${item.sk}.json`,
        Body: JSON.stringify(item),
        StorageClass: 'GLACIER'
      });
    }
  }
};
```

### Data Purge Procedures

```sql
-- Soft delete with grace period
CREATE OR REPLACE PROCEDURE soft_delete_workspace(workspace_id UUID)
LANGUAGE plpgsql AS $$
BEGIN
    -- Mark for deletion (30-day grace period)
    UPDATE workspaces 
    SET 
        deleted_at = NOW(),
        status = 'pending_deletion',
        deletion_scheduled_at = NOW() + INTERVAL '30 days'
    WHERE id = workspace_id;
    
    -- Cancel active subscriptions
    UPDATE subscriptions
    SET 
        status = 'canceled',
        canceled_at = NOW()
    WHERE workspace_id = workspace_id
    AND status = 'active';
    
    -- Revoke API keys
    UPDATE api_keys
    SET is_active = FALSE
    WHERE workspace_id = workspace_id;
END;
$$;

-- Hard delete after grace period
CREATE OR REPLACE PROCEDURE hard_delete_workspace(workspace_id UUID)
LANGUAGE plpgsql AS $$
BEGIN
    -- Delete in dependency order
    DELETE FROM conversation_messages 
    WHERE conversation_id IN (
        SELECT id FROM conversations WHERE workspace_id = workspace_id
    );
    
    DELETE FROM conversations WHERE workspace_id = workspace_id;
    DELETE FROM meeting_transcript_segments 
    WHERE transcript_id IN (
        SELECT id FROM meeting_transcripts 
        WHERE session_id IN (
            SELECT id FROM meeting_sessions 
            WHERE room_id IN (
                SELECT id FROM meeting_rooms WHERE workspace_id = workspace_id
            )
        )
    );
    
    -- Continue with other tables...
    DELETE FROM agents WHERE workspace_id = workspace_id;
    DELETE FROM voices WHERE workspace_id = workspace_id;
    DELETE FROM workspace_members WHERE workspace_id = workspace_id;
    DELETE FROM workspaces WHERE id = workspace_id;
END;
$$;
```

## Backup & Recovery

### Aurora PostgreSQL Backup Strategy

```yaml
BackupConfiguration:
  # Automated Backups
  automatedBackups:
    enabled: true
    retentionPeriod: 35  # days
    preferredWindow: "03:00-04:00"  # UTC
    
  # Point-in-Time Recovery
  pitr:
    enabled: true
    recoveryWindow: 35  # days
    
  # Cross-Region Backup
  crossRegionCopy:
    enabled: true
    destinationRegion: "eu-west-1"
    copyTags: true
    
  # Manual Snapshots
  manualSnapshots:
    schedule: "0 0 * * 0"  # Weekly
    retention: 90  # days
    
  # Backup Vault Lock
  vaultLock:
    enabled: true
    minRetentionDays: 1
    maxRetentionDays: 365
    changeableForDays: 3
```

### DynamoDB Backup Strategy

```typescript
// Point-in-Time Recovery (PITR)
const enablePITR = async (tableName: string) => {
  await dynamodb.updateContinuousBackups({
    TableName: tableName,
    PointInTimeRecoverySpecification: {
      PointInTimeRecoveryEnabled: true
    }
  });
};

// On-Demand Backups
const createOnDemandBackup = async (tableName: string) => {
  const backupName = `${tableName}-${format(new Date(), 'YYYY-MM-DD-HH-mm')}`;
  
  return await dynamodb.createBackup({
    TableName: tableName,
    BackupName: backupName
  });
};

// Automated Backup Schedule
const backupSchedule = {
  usageEvents: {
    frequency: 'daily',
    retention: 35,
    crossRegion: true
  },
  auditLogs: {
    frequency: 'daily',
    retention: 2555,  // 7 years
    crossRegion: true,
    vaultLock: true
  }
};
```

### S3 Backup & Replication

```json
{
  "ReplicationConfiguration": {
    "Role": "arn:aws:iam::ACCOUNT:role/S3ReplicationRole",
    "Rules": [
      {
        "ID": "cross-region-replication",
        "Status": "Enabled",
        "Priority": 1,
        "Filter": {
          "Prefix": ""
        },
        "DeleteMarkerReplication": {
          "Status": "Enabled"
        },
        "Destination": {
          "Bucket": "arn:aws:s3:::sawt-backup-eu-west-1",
          "StorageClass": "STANDARD",
          "ReplicationTime": {
            "Status": "Enabled",
            "Time": {
              "Minutes": 15
            }
          },
          "Metrics": {
            "Status": "Enabled",
            "Minutes": 15
          }
        }
      }
    ]
  },
  "VersioningConfiguration": {
    "Status": "Enabled"
  },
  "LifecycleConfiguration": {
    "Rules": [
      {
        "ID": "version-cleanup",
        "Status": "Enabled",
        "NoncurrentVersionExpiration": {
          "NoncurrentDays": 30
        }
      }
    ]
  }
}
```

### Recovery Procedures

```typescript
// Recovery Time Objectives (RTO) and Recovery Point Objectives (RPO)
const recoveryObjectives = {
  postgresql: {
    rto: '15 minutes',
    rpo: '5 minutes',
    procedure: async (targetTime: Date) => {
      // 1. Identify snapshot closest to target time
      const snapshot = await findClosestSnapshot(targetTime);
      
      // 2. Restore to new cluster
      const newCluster = await restoreFromSnapshot(snapshot, targetTime);
      
      // 3. Replay WAL to target time
      await replayWAL(newCluster, targetTime);
      
      // 4. Update connection strings
      await updateDNS(newCluster.endpoint);
    }
  },
  
  dynamodb: {
    rto: '5 minutes',
    rpo: '0 minutes',  // PITR
    procedure: async (tableName: string, targetTime: Date) => {
      await dynamodb.restoreTableToPointInTime({
        SourceTableName: tableName,
        TargetTableName: `${tableName}-restored`,
        RestoreDateTime: targetTime
      });
    }
  },
  
  s3: {
    rto: '1 hour',
    rpo: '15 minutes',
    procedure: async (bucket: string, prefix: string) => {
      // Use S3 Batch Operations for large restores
      await s3Control.createJob({
        Operation: {
          S3InitiateRestoreObject: {
            ExpirationInDays: 7,
            GlacierJobTier: 'BULK'
          }
        },
        Manifest: {
          Spec: {
            Format: 'S3BatchOperations_CSV_20180820'
          },
          Location: {
            ObjectArn: `arn:aws:s3:::${bucket}/restore-manifest.csv`
          }
        }
      });
    }
  }
};
```

## Data Residency

### Regional Deployment Architecture

```mermaid
flowchart TB
    subgraph Global["Global Services"]
        DNS[Route53 Geolocation]
        CF[CloudFront]
        Auth[Cognito Global]
    end
    
    subgraph US["US Region (us-east-1)"]
        US_API[API Gateway]
        US_DB[(Aurora PostgreSQL)]
        US_DDB[DynamoDB]
        US_S3[S3 Bucket]
        US_OS[OpenSearch]
    end
    
    subgraph EU["EU Region (eu-west-1)"]
        EU_API[API Gateway]
        EU_DB[(Aurora PostgreSQL)]
        EU_DDB[DynamoDB]
        EU_S3[S3 Bucket]
        EU_OS[OpenSearch]
    end
    
    subgraph GCC["GCC Region (me-south-1)"]
        GCC_API[API Gateway]
        GCC_DB[(Aurora PostgreSQL)]
        GCC_DDB[DynamoDB]
        GCC_S3[S3 Bucket]
        GCC_OS[OpenSearch]
    end
    
    subgraph GlobalData["Global Data (US Only)"]
        GlobalDB[(Global Users DB)]
        Billing[(Billing Data)]
        Analytics[(Cross-Region Analytics)]
    end
    
    User --> DNS
    DNS -->|US Users| US_API
    DNS -->|EU Users| EU_API
    DNS -->|GCC Users| GCC_API
    
    US_API --> US_DB
    EU_API --> EU_DB
    GCC_API --> GCC_DB
    
    US_DB -.->|Replication| GlobalDB
    EU_DB -.->|Replication| GlobalDB
    GCC_DB -.->|Replication| GlobalDB
```

### Data Residency Matrix

| Data Category | US Region | EU Region | GCC Region | Global |
|---------------|-----------|-----------|------------|--------|
| **User Accounts** | ✓ | ✓ | ✓ | Master in user's region |
| **Workspace Data** | ✓ | ✓ | ✓ | Isolated to workspace region |
| **Voice Models** | ✓ | ✓ | ✓ | Replicated from source |
| **Audio Files** | ✓ | ✓ | ✓ | Generated in-region |
| **Usage Events** | ✓ | ✓ | ✓ | Aggregated globally |
| **Billing Data** | ✓ | - | - | US only (Stripe) |
| **Audit Logs** | ✓ | ✓ | ✓ | Region-bound |
| **Analytics** | ✓ | ✓ | ✓ | Cross-region aggregation |
| **Support Tickets** | ✓ | - | - | US only |

### Cross-Region Data Handling

```typescript
// Data residency service
class DataResidencyService {
  // Determine data storage region based on workspace settings
  async getStorageRegion(workspaceId: string): Promise<string> {
    const workspace = await this.db.workspaces.findById(workspaceId);
    
    // Workspace-level data residency setting
    return workspace.region || 'us-east-1';
  }
  
  // Route API request to appropriate region
  async routeRequest(request: Request, workspaceId: string): Promise<Response> {
    const targetRegion = await this.getStorageRegion(workspaceId);
    const currentRegion = process.env.AWS_REGION;
    
    if (targetRegion !== currentRegion) {
      // Proxy request to target region
      return this.proxyToRegion(request, targetRegion);
    }
    
    return this.handleRequest(request);
  }
  
  // Cross-region replication for global access
  async replicateVoiceModel(voiceId: string, targetRegion: string): Promise<void> {
    const voice = await this.getVoice(voiceId);
    
    // Replicate model artifacts
    await this.s3.copyObject({
      CopySource: `${voice.sourceBucket}/${voice.modelPath}`,
      Bucket: `sawt-voice-models-${targetRegion}`,
      Key: voice.modelPath
    });
    
    // Update registry
    await this.voiceRegistry.registerRegionalModel(voiceId, targetRegion);
  }
  
  // Data export for compliance (GDPR, etc.)
  async exportWorkspaceData(workspaceId: string): Promise<DataExport> {
    const region = await this.getStorageRegion(workspaceId);
    
    // Collect all workspace data
    const exportData = {
      users: await this.exportUsers(workspaceId),
      voices: await this.exportVoices(workspaceId),
      conversations: await this.exportConversations(workspaceId),
      usage: await this.exportUsage(workspaceId),
      billing: await this.exportBilling(workspaceId)
    };
    
    // Package and encrypt
    return this.packageExport(exportData, workspaceId);
  }
}
```

### Compliance Controls

```yaml
DataResidencyControls:
  gdpr:
    euDataInEU: true
    rightToDeletion: true
    dataPortability: true
    dpoContact: "dpo@sawt.ai"
    
  saudiCompliance:
    gccDataInGCC: true
    mirroringRequired: false
    localEncryption: true
    
  crossBorderTransfer:
    mechanism: "Standard Contractual Clauses"
    approvedCountries: ["US", "EU", "UK", "Canada", "Japan", "Singapore"]
    
  encryption:
    atRest: "AES-256"
    inTransit: "TLS 1.3"
    keyManagement: "AWS KMS with regional keys"
```

## Migration Strategy

### Schema Migration Tooling

We use **golang-migrate** for database migrations due to its:
- Version control integration
- Multi-database support
- Transaction safety
- Rollback capabilities

```
migrations/
├── 001_create_users_table.up.sql
├── 001_create_users_table.down.sql
├── 002_create_workspaces_table.up.sql
├── 002_create_workspaces_table.down.sql
├── 003_create_voices_table.up.sql
├── 003_create_voices_table.down.sql
└── ...
```

### Migration File Structure

```sql
-- 004_add_voice_embeddings.up.sql
-- +migrate Up

-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- Create embeddings table
CREATE TABLE voice_embeddings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voice_id UUID NOT NULL REFERENCES voices(id) ON DELETE CASCADE,
    embedding VECTOR(1536) NOT NULL,
    model_version VARCHAR(50) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    
    UNIQUE(voice_id, model_version)
);

-- Create HNSW index
CREATE INDEX idx_voice_embeddings_hnsw ON voice_embeddings 
    USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);

-- Backfill existing voices
INSERT INTO voice_embeddings (voice_id, embedding, model_version)
SELECT 
    id,
    generate_random_vector(1536),  -- Placeholder, actual embedding generated by service
    'text-embedding-3-small'
FROM voices
WHERE status = 'active';

-- +migrate Down

DROP INDEX IF EXISTS idx_voice_embeddings_hnsw;
DROP TABLE IF EXISTS voice_embeddings;
```

### Migration Execution

```typescript
// Migration runner
class DatabaseMigration {
  constructor(private db: Knex) {}

  async migrate(): Promise<void> {
    // Check migration table exists
    const hasTable = await this.db.schema.hasTable('schema_migrations');
    if (!hasTable) {
      await this.createMigrationsTable();
    }

    // Get pending migrations
    const pending = await this.getPendingMigrations();
    
    for (const migration of pending) {
      console.log(`Running migration: ${migration.name}`);
      
      await this.db.transaction(async (trx) => {
        // Execute migration
        await trx.raw(migration.sql);
        
        // Record migration
        await trx('schema_migrations').insert({
          version: migration.version,
          applied_at: new Date()
        });
      });
    }
  }

  async rollback(steps: number = 1): Promise<void> {
    const applied = await this.getAppliedMigrations(steps);
    
    for (const migration of applied) {
      console.log(`Rolling back: ${migration.name}`);
      
      await this.db.transaction(async (trx) => {
        // Execute rollback
        await trx.raw(migration.downSql);
        
        // Remove migration record
        await trx('schema_migrations')
          .where('version', migration.version)
          .delete();
      });
    }
  }
}
```

### Zero-Downtime Migration Patterns

```sql
-- Pattern 1: Add Column (nullable first)
-- Step 1: Add nullable column
ALTER TABLE voices ADD COLUMN quality_score FLOAT;

-- Step 2: Backfill in batches
UPDATE voices 
SET quality_score = 0.5 
WHERE quality_score IS NULL 
AND id IN (SELECT id FROM voices WHERE quality_score IS NULL LIMIT 1000);

-- Step 3: Make non-nullable after backfill complete
ALTER TABLE voices ALTER COLUMN quality_score SET NOT NULL;

-- Pattern 2: Rename Column
-- Step 1: Add new column
ALTER TABLE agents ADD COLUMN new_config JSONB;

-- Step 2: Sync in application (dual write)
-- Application writes to both columns

-- Step 3: Backfill
UPDATE agents SET new_config = old_config::JSONB;

-- Step 4: Switch reads to new column

-- Step 5: Drop old column
ALTER TABLE agents DROP COLUMN old_config;

-- Pattern 3: Large Table Changes (using shadow table)
-- Step 1: Create shadow table with new schema
CREATE TABLE conversations_new (LIKE conversations INCLUDING ALL);
-- Add/modify columns as needed

-- Step 2: Set up replication trigger
CREATE OR REPLACE FUNCTION replicate_to_shadow()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO conversations_new SELECT * FROM NEW;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER conversations_replicate
    AFTER INSERT ON conversations
    FOR EACH ROW EXECUTE FUNCTION replicate_to_shadow();

-- Step 3: Backfill existing data in chunks
INSERT INTO conversations_new 
SELECT * FROM conversations 
WHERE id > last_processed_id 
ORDER BY id 
LIMIT 10000;

-- Step 4: Cutover (brief lock)
BEGIN;
    ALTER TABLE conversations RENAME TO conversations_old;
    ALTER TABLE conversations_new RENAME TO conversations;
    DROP TRIGGER conversations_replicate;
COMMIT;

-- Step 5: Clean up
DROP TABLE conversations_old;
```

### Version Management

```yaml
# Migration versioning strategy
Versioning:
  format: "{timestamp}_{description}.sql"
  example: "20240115120000_add_voice_embeddings.sql"
  
  branching:
    strategy: "linear"  # No branching, sequential
    conflictResolution: "manual"
    
  environments:
    development:
      autoMigrate: true
      seedData: true
      
    staging:
      autoMigrate: false
      requireApproval: true
      
    production:
      autoMigrate: false
      maintenanceWindow: "02:00-04:00 UTC"
      requireDbaApproval: true
      rollbackPlan: required
      
  validation:
    preFlightChecks:
      - "No destructive changes without flag"
      - "All migrations have down scripts"
      - "No raw SQL without review"
      - "Index creation uses CONCURRENTLY"
```

### Migration Safety Checks

```typescript
// Pre-migration validation
class MigrationValidator {
  async validate(migration: Migration): Promise<ValidationResult> {
    const checks = await Promise.all([
      this.checkDestructiveOperations(migration),
      this.checkIndexCreation(migration),
      this.checkLongRunningOperations(migration),
      this.checkLockDurations(migration)
    ]);
    
    return {
      valid: checks.every(c => c.valid),
      warnings: checks.flatMap(c => c.warnings),
      errors: checks.flatMap(c => c.errors)
    };
  }

  private checkDestructiveOperations(migration: Migration): CheckResult {
    const destructive = ['DROP TABLE', 'DROP COLUMN', 'TRUNCATE'];
    const hasDestructive = destructive.some(op => 
      migration.sql.toUpperCase().includes(op)
    );
    
    return {
      valid: !hasDestructive || migration.hasExplicitApproval,
      warnings: hasDestructive ? ['Destructive operation detected'] : [],
      errors: []
    };
  }

  private checkIndexCreation(migration: Migration): CheckResult {
    const hasCreateIndex = migration.sql.toUpperCase().includes('CREATE INDEX');
    const hasConcurrently = migration.sql.toUpperCase().includes('CONCURRENTLY');
    
    return {
      valid: !hasCreateIndex || hasConcurrently,
      warnings: [],
      errors: hasCreateIndex && !hasConcurrently 
        ? ['CREATE INDEX must use CONCURRENTLY to avoid locks'] 
        : []
    };
  }
}
```

---

## Security Cross-Reference

For detailed encryption specifications, key management, and access controls, refer to:
- [Security Architecture](./security-architecture.md) - Encryption at rest and in transit
- [Authentication & Authorization](./auth-architecture.md) - Data access controls
- [Compliance](./compliance-architecture.md) - Data protection requirements

## Related Documents

- [System Architecture](./system-architecture.md) - Overall system design
- [API Architecture](./api-architecture.md) - API data contracts
- [Infrastructure Architecture](./infrastructure-architecture.md) - Database infrastructure
