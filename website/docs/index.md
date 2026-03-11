---
sidebar_position: 0
slug: /
title: "Sawt AI Documentation"
---

# Sawt AI - Arabic-First Voice AI Platform

**Enterprise Architecture Documentation Suite**

Welcome to the comprehensive technical documentation for Sawt AI, the Arabic-first voice AI platform. This documentation covers everything from product vision to low-level implementation details, designed to support building a scalable, enterprise-grade platform.

## Documentation Structure

### Whitepaper
Founding vision, market analysis, and competitive positioning. Start here to understand the strategic context.
- [Product Vision Whitepaper](whitepaper/product-vision-whitepaper) - Platform vision, market opportunity, and product thesis
- [Competitive Landscape](whitepaper/competitive-landscape) - Analysis of ElevenLabs, Deepgram, PlayHT, and other competitors
- [ElevenLabs Feature Parity Matrix](whitepaper/elevenlabs-feature-parity-matrix) - Feature-by-feature comparison and gap analysis

### Product
Product requirements, pricing, and go-to-market strategy.
- [Product Requirements Document](product/product-requirements-document) - User personas, journeys, and feature specifications
- [Pricing & Monetization](product/pricing-and-monetization-strategy) - Credit-based pricing model with MENA-optimized tiers
- [Go-to-Market Strategy](product/go-to-market-strategy) - 4-phase GTM from developer adoption to global expansion

### Architecture
High-level system design and architectural decisions.
- [System Architecture (HLD)](architecture/system-architecture-hld) - 7-layer architecture with C4 diagrams
- [Data Architecture](architecture/data-architecture) - Polyglot persistence with 25+ entity ERD
- [Security Architecture](architecture/security-architecture) - STRIDE threat model, auth flows, encryption
- [Infrastructure Architecture](architecture/infrastructure-architecture) - AWS EKS, GPU clusters, networking

### Architecture Decision Records (ADRs)
12 key technical decisions with full context, options evaluated, and rationale.

| ADR | Decision |
|-----|----------|
| [ADR-001](adrs/ADR-001-monorepo-vs-multirepo) | Turborepo Monorepo |
| [ADR-002](adrs/ADR-002-api-gateway-selection) | Kong Gateway |
| [ADR-003](adrs/ADR-003-model-serving-infrastructure) | NVIDIA Triton + Ray Serve |
| [ADR-004](adrs/ADR-004-database-strategy) | Polyglot Persistence |
| [ADR-005](adrs/ADR-005-streaming-architecture) | WebSocket + gRPC + WebRTC |
| [ADR-006](adrs/ADR-006-sdk-generation-strategy) | Fern SDK Generation |
| [ADR-007](adrs/ADR-007-billing-and-metering) | Stripe + Custom Metering |
| [ADR-008](adrs/ADR-008-agent-runtime-technology) | LiveKit Runtime |
| [ADR-009](adrs/ADR-009-identity-and-auth) | WorkOS Identity |
| [ADR-010](adrs/ADR-010-service-granularity) | Modular Monolith + Microservices |
| [ADR-011](adrs/ADR-011-event-driven-architecture) | EventBridge + SQS + SNS |
| [ADR-012](adrs/ADR-012-workflow-orchestration) | Temporal.io |

### Low-Level Design
Detailed service designs with schemas, algorithms, and API contracts.
- [Control Plane](lld/control-plane-lld) - Auth, billing, workspace management
- [TTS Service](lld/tts-service-lld) - Text-to-speech with streaming
- [STT Service](lld/stt-service-lld) - Speech-to-text with diarization
- [Voice Cloning](lld/voice-cloning-service-lld) - Instant and professional cloning
- [Conversational Agents](lld/conversational-agents-lld) - Agent orchestration engine
- [Multi-Agent Meeting Rooms](lld/multi-agent-meeting-rooms-lld) - Unique differentiator feature
- [Dubbing Pipeline](lld/dubbing-pipeline-lld) - 9-step video dubbing workflow
- [Billing & Metering](lld/billing-and-metering-lld) - Credit ledger and Stripe integration
- [Voice Marketplace](lld/voice-library-marketplace-lld) - Discovery, sharing, and rewards

### API Design
RESTful API specifications, WebSocket protocols, and SDK strategy.
- [API Design Guidelines](api-design/api-design-guidelines) - Conventions, error codes, pagination
- [API Specification Overview](api-design/api-specification-overview) - 88 endpoints across 17 resources
- [WebSocket Protocol](api-design/websocket-protocol-design) - Real-time streaming protocols
- [SDK Strategy](api-design/sdk-strategy) - Auto-generated SDKs for 8 platforms

### Infrastructure
Cloud infrastructure, CI/CD, observability, and disaster recovery.
- [GPU Serving](infrastructure/gpu-serving-architecture) - NVIDIA Triton on EKS with auto-scaling
- [CI/CD Pipeline](infrastructure/cicd-pipeline-design) - GitHub Actions + ArgoCD GitOps
- [Observability](infrastructure/observability-strategy) - Logging, metrics, tracing, alerting
- [Disaster Recovery](infrastructure/disaster-recovery-plan) - Multi-AZ HA with DR runbooks

### Frontend
Web console and embeddable widget designs.
- [Web Console](frontend/web-console-design) - Next.js 14+ with RTL support
- [Agent Widget](frontend/agent-widget-design) - Embeddable Preact widget (<50KB)

### Arabic-Specific
Arabic NLP pipeline and localization strategy.
- [Arabic NLP Pipeline](arabic-specific/arabic-nlp-pipeline) - Diacritization, dialect detection, G2P
- [RTL & Localization](arabic-specific/rtl-and-localization) - Bidirectional UI, i18n, cultural considerations

### Testing
Comprehensive testing strategy and performance benchmarks.
- [Testing Strategy](testing/testing-strategy) - Unit, integration, E2E, load, chaos, security
- [Performance Benchmarks](testing/performance-benchmarks) - SLI targets and load test profiles

### Delivery
Execution plans, team structure, and risk management.
- [Phase 1 Execution Plan](delivery/phase1-execution-plan) - MVP scope with 55+ tasks
- [Team Structure](delivery/team-structure) - Org chart and hiring plan
- [Risk Register](delivery/risk-register) - 20 risks with mitigation strategies
