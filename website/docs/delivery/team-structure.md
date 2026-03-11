---
sidebar_position: 2
title: "Team Structure"
---

# Team Structure — Sawt AI Arabic Voice Platform

**Version:** 1.0  
**Last Updated:** 2026-03-12  
**Owner:** CTO / Founder  
**Scope:** Phase 1 through Phase 4 hiring plan and collaboration model

---

## Table of Contents

1. [Organization Chart](#1-organization-chart)
2. [Role Descriptions](#2-role-descriptions)
3. [Hiring Priority](#3-hiring-priority)
4. [Team Scaling by Phase](#4-team-scaling-by-phase)
5. [Collaboration Model](#5-collaboration-model)

---

## 1. Organization Chart

```mermaid
graph TD
    CEO[CEO / Co-Founder]
    CTO[CTO / Architect]
    CEO --> CTO

    BL[Backend Lead\nPlatform API + Billing]
    ML[ML Platform Lead\nTTS + STT + Models]
    FL[Frontend Lead\nWeb Console]
    DX[SDK / DX Engineer\nSDKs + Docs]
    SRE[DevOps / SRE Lead\nInfra + Reliability]

    CTO --> BL
    CTO --> ML
    CTO --> FL
    CTO --> DX
    CTO --> SRE

    BE1[Backend Engineer 1\nAuth + API]
    BE2[Backend Engineer 2\nBilling + Metering]
    MLE1[ML Engineer 1\nTTS Specialist]
    MLE2[ML Engineer 2\nSTT + Fine-tuning]
    FE1[Frontend Engineer 1\nReact + RTL]
    SREENG[SRE Engineer\nCI/CD + Monitoring]

    BL --> BE1
    BL --> BE2
    ML --> MLE1
    ML --> MLE2
    FL --> FE1
    SRE --> SREENG
```

---

## 2. Role Descriptions

### 2.1 CTO / Architect

**Responsibilities:**
- Set technical vision and architecture standards across all services
- Final decision authority on technology choices, infrastructure, and security posture
- Lead cross-workstream design reviews (ADRs, LLDs)
- Unblock engineers on architectural ambiguities
- Represent engineering in investor and enterprise customer conversations

**Required Skills:**
- Distributed systems design at scale
- Deep experience with audio/ML platforms
- Cloud architecture (AWS preferred)
- Team leadership, hiring, and mentorship

**Phase 1 Deliverables:**
- Complete architecture documentation (HLD, LLD, ADRs)
- All critical design decisions made and documented by Week 2
- Engineering hiring plan finalized
- Phase 1 launch sign-off

---

### 2.2 Backend Lead

**Responsibilities:**
- Own the Platform API (FastAPI): auth, billing, metering, rate limiting, tenant management
- Code review and quality standards for all backend services
- DynamoDB schema design and access patterns
- Stripe and WorkOS integration
- On-call escalation for production API incidents

**Required Skills:**
- Python (FastAPI/asyncio), DynamoDB, PostgreSQL
- OAuth2 / JWT / API security patterns
- Stripe payment integration
- Distributed system patterns (idempotency, eventual consistency)

**Phase 1 Deliverables (B-1 through B-13):**
- Fully functional Platform API with auth, billing, metering
- Unit coverage ≥ 80%, integration tests passing

---

### 2.3 ML Platform Lead

**Responsibilities:**
- Own TTS and STT service architecture and model operations
- Arabic model evaluation, selection, and fine-tuning
- GPU cluster management and inference optimization
- Arabic text processing pipeline
- Voice cloning pipeline development

**Required Skills:**
- PyTorch / HuggingFace / VLLM
- Arabic NLP (diacritics, dialect processing, phonemes)
- GPU optimization (batching, quantization, CUDA)
- Whisper / TTS model fine-tuning
- Audio processing (librosa, ffmpeg)

**Phase 1 Deliverables (C-1 through C-13, D-1 through D-9):**
- TTS service with streaming, 10 voices, instant cloning
- STT service with streaming, WER <10% on MSA
- All ML services unit and integration tested

---

### 2.4 Frontend Lead

**Responsibilities:**
- Own the Web Console (Next.js 14, TypeScript, Tailwind)
- Arabic RTL design system and component library
- Performance optimization (Core Web Vitals)
- Playwright E2E tests and Percy visual regression tests
- Design collaboration with product/UX

**Required Skills:**
- React 18, Next.js 14, TypeScript
- Arabic RTL layout and typography (deep experience required)
- Tailwind CSS, Radix UI or equivalent
- WebSocket and streaming audio in browser
- Playwright E2E testing

**Phase 1 Deliverables (E-1 through E-13):**
- Full web console: playground, voice mgmt, API keys, usage, billing
- RTL and LTR fully functional
- E2E test suite passing

---

### 2.5 SDK / DX Engineer

**Responsibilities:**
- Own Python and TypeScript SDKs
- OpenAPI spec maintenance and SDK generation pipeline
- Developer documentation (Mintlify)
- Postman collections, code examples, cookbook
- Developer experience feedback loop (gather input from beta users)

**Required Skills:**
- Python packaging (PyPI, poetry), TypeScript (npm)
- OpenAPI 3.1, openapi-generator
- Technical writing and documentation
- DX sensibility: building tools developers love
- Arabic context awareness for docs localization

**Phase 1 Deliverables (F-1 through F-15):**
- Python SDK v1.0 on PyPI, TypeScript SDK v1.0 on npm
- Complete API reference docs and quickstart guides
- Postman collection published

---

### 2.6 DevOps / SRE Lead

**Responsibilities:**
- Own EKS infrastructure (Terraform, ArgoCD, GitOps)
- CI/CD pipeline (GitHub Actions → ECR → ArgoCD)
- Observability stack (Prometheus, Grafana, Loki, Tempo)
- GPU node provisioning and management
- Security hardening (WAF, Secrets Manager, network policies)
- On-call rotations and incident management

**Required Skills:**
- Kubernetes (EKS), Terraform, Helm
- GitHub Actions, ArgoCD (GitOps)
- Prometheus, Grafana, Loki stack
- AWS networking (VPC, NLB, CloudFront, WAF)
- NVIDIA GPU operator, Spot instance lifecycle management

**Phase 1 Deliverables (A-1 through A-14):**
- Full production-grade EKS cluster in 2 regions
- Observability, alerting, and on-call configured
- CI/CD pipeline end-to-end functional

---

## 3. Hiring Priority

### Critical Path (Hire Before Phase 1 Kickoff)

These roles block Phase 1 from starting. Must be in-seat by Day 1:

| Priority | Role | Why Critical |
|----------|------|-------------|
| 🔴 P0 | CTO / Architect | All decisions blocked without architecture leadership |
| 🔴 P0 | ML Platform Lead | Model selection (C-1, D-1) must start Week 1 |
| 🔴 P0 | DevOps / SRE Lead | Infrastructure (A-1) must start Week 1 |
| 🔴 P0 | Backend Lead | FastAPI scaffold (B-1) starts Week 2 |

### High Priority (Hire in First 4 Weeks)

| Priority | Role | When Needed |
|----------|------|-------------|
| 🟠 P1 | ML Engineer 1 (TTS) | Week 3 — parallel TTS development |
| 🟠 P1 | Frontend Lead | Week 1 — design system must start early |
| 🟠 P1 | SDK / DX Engineer | Week 6 — OpenAPI spec ready by then |

### Can Be Deferred

| Priority | Role | When Needed |
|----------|------|-------------|
| 🟡 P2 | Backend Engineer 1 | Week 4 — auth work starts |
| 🟡 P2 | ML Engineer 2 (STT) | Week 4 — fine-tuning starts |
| 🟡 P2 | Frontend Engineer 1 | Week 4 — parallel UI work |
| 🟡 P2 | SRE Engineer | Week 6 — after core infra is up |
| 🟢 P3 | Backend Engineer 2 | Week 6 — billing work starts |

---

## 4. Team Scaling by Phase

### Phase 1: MVP Launch (Weeks 1–16) — 8–10 People

```
CTO
├── Backend Lead + 2 Backend Engineers
├── ML Platform Lead + 2 ML Engineers
├── Frontend Lead + 1 Frontend Engineer
├── SDK / DX Engineer
└── DevOps/SRE Lead + 1 SRE Engineer
```

**Total:** 10 people  
**Focus:** Ship MVP — TTS, STT, Voice Cloning, Billing, SDKs, Web Console

---

### Phase 2: Agent Engine + Expansion (Months 5–9) — 12–16 People

**New Hires:**
- Agent Engine Lead (Go expert, WebSocket, LLM orchestration)
- 2× Agent Engineers
- ML Engineer 3 (additional dialects: Gulf, Levantine)
- Backend Engineer 3 (Agent Engine support)
- Product Manager (as team grows)
- QA / Test Engineer

**Total:** 14–16 people  
**Focus:** Agent Engine, 4+ Arabic dialects, Go SDK, enterprise features

---

### Phase 3: Meeting Service + Enterprise (Months 10–15) — 18–22 People

**New Hires:**
- Meeting Service Lead (WebRTC, Mediasoup, SFU)
- 2× Meeting Engineers
- Security Engineer (dedicated)
- Data Engineer (analytics, billing data warehouse)
- Technical Account Manager (enterprise)
- 2× ML Engineers (custom fine-tuning platform)

**Total:** 18–22 people  
**Focus:** Meeting Service, custom fine-tuning, enterprise security (SAML, audit logs)

---

### Phase 4: Scale (Month 16+) — 25+ People

**New Function Areas:**
- Customer Success team (2–3 people)
- Developer Relations (1–2 people)
- Solutions Architects (1–2 people)
- Data Science team for model quality (2 people)
- Infrastructure scaling engineers (2 people)

**Total:** 25+ people  
**Focus:** International expansion, self-serve enterprise, platform ecosystem

---

## 5. Collaboration Model

### 5.1 Agile Cadence (2-Week Sprints)

| Ceremony | Frequency | Duration | Participants |
|----------|-----------|----------|-------------|
| Sprint Planning | Every 2 weeks (Monday) | 2 hours | Full team |
| Daily Standup | Every day (async) | 15 min written | Full team |
| Sprint Demo | Every 2 weeks (Friday) | 1 hour | Full team + stakeholders |
| Sprint Retro | Every 2 weeks (Friday) | 1 hour | Engineering team |
| Architecture Review | Weekly (Wednesday) | 1 hour | CTO + leads |
| On-call Handoff | Weekly (Monday) | 15 min | SRE + on-call engineers |

### 5.2 Async-First Communication

Sawt AI operates as a remote-first team with engineers across MENA and Europe time zones.

- **Slack**: Primary real-time communication. Channels: `#engineering`, `#ml-platform`, `#frontend`, `#sre`, `#incidents`, `#deploys`
- **Linear**: Sprint tracking, bug reports, feature requests
- **Notion**: Architecture docs, runbooks, meeting notes, onboarding
- **GitHub**: Code, PRs, code review — all decisions documented in PR descriptions
- **Loom**: Async demos, architecture walkthroughs

### 5.3 Cross-Team Communication

**Interface contracts between teams:**

| Teams | Interface | Owner |
|-------|-----------|-------|
| Backend ↔ ML Platform | Internal service APIs (REST/gRPC) | Backend Lead defines contract |
| Backend ↔ Frontend | Platform API (OpenAPI spec) | Backend Lead publishes spec |
| ML Platform ↔ SRE | GPU node requirements, resource requests | ML Lead communicates to SRE |
| SDK/DX ↔ Backend | OpenAPI finalization | SDK Lead coordinates |

**Breaking change policy**: Any change to a service's API that is consumed by another team requires a 1-week notice period with an ADR and migration plan before implementation.

### 5.4 On-Call Rotation

- Phase 1: Two engineers on-call rotation (Backend Lead + SRE Lead)
- Page via PagerDuty with 5-minute acknowledgment SLA
- Post-incident review (PIR) required for any P1 incident within 48 hours
- PIR published to `#engineering` channel; action items tracked in Linear
