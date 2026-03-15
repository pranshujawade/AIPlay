# Sawt AI - Arabic Voice AI Platform

## Documentation Index

This repository contains the complete enterprise documentation suite for building an Arabic-first Voice AI platform. The documentation follows a top-down approach: strategic vision flows into product requirements, which drive architecture, which is justified by ADRs, and realized through low-level designs.

### Reading Order

| Phase | Directory | Documents | Purpose |
|-------|-----------|-----------|---------|
| 1 | `00-whitepaper/` | Vision, Competitive Landscape, Feature Parity | Why we exist, what the market looks like |
| 2 | `01-product/` | PRD, Pricing Strategy, GTM | What we build, how we monetize, how we sell |
| 3 | `02-architecture/` | System HLD, Data, Security, Infrastructure | How the system is structured at a high level |
| 4 | `03-adrs/` | 12 Architecture Decision Records | Why we chose specific technologies and patterns |
| 5 | `04-lld/` | 9 Low-Level Design documents | Detailed design for each major subsystem |
| 6 | `05-api-design/` | API Guidelines, Spec, WebSocket, SDK Strategy | Developer-facing interface contracts |
| 7 | `06-infrastructure/` | GPU Serving, CI/CD, Observability, DR | Operational infrastructure design |
| 8 | `07-frontend/` | Web Console, Agent Widget | Client application design |
| 9 | `08-arabic-specific/` | NLP Pipeline, RTL & Localization | Arabic language-specific engineering |
| 10 | `09-testing/` | Testing Strategy, Performance Benchmarks | Quality assurance approach |
| 11 | `10-delivery/` | Execution Plan, Team Structure, Risk Register | How we ship |
| 12 | `11-openclaw-integration/` | Strategy, HLD, LLD, Security Threat Model | OpenClaw integration & distribution strategy |

---

### Document Map

#### 00 - Whitepaper & Strategy
- [Product Vision Whitepaper](00-whitepaper/product-vision-whitepaper.md) - Founding thesis, market opportunity, differentiation
- [Competitive Landscape](00-whitepaper/competitive-landscape.md) - Deep-dive on ElevenLabs, PlayHT, Deepgram, Resemble, WellSaid
- [ElevenLabs Feature Parity Matrix](00-whitepaper/elevenlabs-feature-parity-matrix.md) - Feature-by-feature gap analysis

#### 01 - Product
- [Product Requirements Document](01-product/product-requirements-document.md) - Personas, user journeys, feature specs, priorities
- [Pricing & Monetization Strategy](01-product/pricing-and-monetization-strategy.md) - Credit model, tiers, overage, enterprise
- [Go-to-Market Strategy](01-product/go-to-market-strategy.md) - Arabic-first GTM, developer adoption, enterprise sales

#### 02 - Architecture
- [System Architecture HLD](02-architecture/system-architecture-hld.md) - Layered architecture, component diagrams, data flows
- [Data Architecture](02-architecture/data-architecture.md) - Data models, ERD, storage strategy, retention
- [Security Architecture](02-architecture/security-architecture.md) - Threat model, encryption, auth, compliance
- [Infrastructure Architecture](02-architecture/infrastructure-architecture.md) - AWS topology, GPU serving, networking, multi-region

#### 03 - Architecture Decision Records
- [ADR-001: Monorepo vs Multi-Repo](03-adrs/ADR-001-monorepo-vs-multirepo.md)
- [ADR-002: API Gateway Selection](03-adrs/ADR-002-api-gateway-selection.md)
- [ADR-003: Model Serving Infrastructure](03-adrs/ADR-003-model-serving-infrastructure.md)
- [ADR-004: Database Strategy](03-adrs/ADR-004-database-strategy.md)
- [ADR-005: Streaming Architecture](03-adrs/ADR-005-streaming-architecture.md)
- [ADR-006: SDK Generation Strategy](03-adrs/ADR-006-sdk-generation-strategy.md)
- [ADR-007: Billing & Metering](03-adrs/ADR-007-billing-and-metering.md)
- [ADR-008: Agent Runtime Technology](03-adrs/ADR-008-agent-runtime-technology.md)
- [ADR-009: Identity & Auth](03-adrs/ADR-009-identity-and-auth.md)
- [ADR-010: Service Granularity](03-adrs/ADR-010-service-granularity.md)
- [ADR-011: Event-Driven Architecture](03-adrs/ADR-011-event-driven-architecture.md)
- [ADR-012: Workflow Orchestration](03-adrs/ADR-012-workflow-orchestration.md)

#### 04 - Low-Level Designs
- [Control Plane LLD](04-lld/control-plane-lld.md) - API gateway, auth, rate limiting, feature flags
- [TTS Service LLD](04-lld/tts-service-lld.md) - Text-to-speech endpoints, streaming, caching
- [STT Service LLD](04-lld/stt-service-lld.md) - Speech-to-text, diarization, timestamps
- [Voice Cloning Service LLD](04-lld/voice-cloning-service-lld.md) - Instant + professional cloning, voice registry
- [Conversational Agents LLD](04-lld/conversational-agents-lld.md) - Agent runtime, RAG, tools, phone, widget, workflows
- [Multi-Agent Meeting Rooms LLD](04-lld/multi-agent-meeting-rooms-lld.md) - Multi-expert AI meetings, orchestration, turn-taking
- [Dubbing Pipeline LLD](04-lld/dubbing-pipeline-lld.md) - Multi-step orchestration, video processing
- [Billing & Metering LLD](04-lld/billing-and-metering-lld.md) - Credit ledger, metering pipeline, Stripe sync
- [Voice Library & Marketplace LLD](04-lld/voice-library-marketplace-lld.md) - Search, sharing, moderation, rewards

#### 05 - API & SDK Design
- [API Design Guidelines](05-api-design/api-design-guidelines.md) - Conventions, versioning, errors, pagination
- [API Specification Overview](05-api-design/api-specification-overview.md) - Complete endpoint catalog
- [WebSocket Protocol Design](05-api-design/websocket-protocol-design.md) - Framing, heartbeat, reconnection
- [SDK Strategy](05-api-design/sdk-strategy.md) - Auto-generation, language targets, DX principles

#### 06 - Infrastructure & Ops
- [GPU Serving Architecture](06-infrastructure/gpu-serving-architecture.md) - Triton/Ray, GPU types, auto-scaling
- [CI/CD Pipeline Design](06-infrastructure/cicd-pipeline-design.md) - GitHub Actions, ArgoCD, environments
- [Observability Strategy](06-infrastructure/observability-strategy.md) - Logging, metrics, tracing, SLIs/SLOs
- [Disaster Recovery Plan](06-infrastructure/disaster-recovery-plan.md) - RTO/RPO, backup, failover

#### 07 - Frontend
- [Web Console Design](07-frontend/web-console-design.md) - Page structure, components, RTL
- [Agent Widget Design](07-frontend/agent-widget-design.md) - Embeddable widget spec, theming

#### 08 - Arabic-Specific
- [Arabic NLP Pipeline](08-arabic-specific/arabic-nlp-pipeline.md) - Diacritization, G2P, dialect detection
- [RTL & Localization](08-arabic-specific/rtl-and-localization.md) - RTL rendering, locale handling

#### 09 - Testing
- [Testing Strategy](09-testing/testing-strategy.md) - Unit/integration/E2E/load/chaos testing
- [Performance Benchmarks](09-testing/performance-benchmarks.md) - Latency targets, throughput, load test scenarios

#### 10 - Delivery
- [Phase 1 Execution Plan](10-delivery/phase1-execution-plan.md) - MVP scope, task breakdown
- [Team Structure](10-delivery/team-structure.md) - Roles, responsibilities, hiring
- [Risk Register](10-delivery/risk-register.md) - Technical risks, mitigations

#### 11 - OpenClaw Integration
- [Integration Strategy & Approaches](11-openclaw-integration/integration-strategy-approaches.md) - 5 approaches evaluated, build-vs-buy, phased recommendation
- [OpenClaw Integration HLD](11-openclaw-integration/openclaw-integration-hld.md) - C4 diagrams, component mapping, data flows, network architecture
- [OpenClaw Integration LLD](11-openclaw-integration/openclaw-integration-lld.md) - API contracts, skill implementation, hooks, voice call config, testing
- [OpenClaw Security & Threat Model](11-openclaw-integration/openclaw-security-threat-model.md) - STRIDE analysis, credential management, hardening, compliance

---

### Conventions

- **Diagrams**: Mermaid syntax (renderable in GitHub, VS Code, Mintlify)
- **ADR format**: Michael Nygard template (Status, Context, Decision, Consequences)
- **Cross-references**: Relative markdown links between documents
- **Code examples**: Language-tagged fenced code blocks
- **Tables**: GitHub-flavored markdown tables
