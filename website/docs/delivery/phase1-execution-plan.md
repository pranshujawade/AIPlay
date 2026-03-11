---
sidebar_position: 1
title: "Phase 1 Execution Plan"
---

# Phase 1 Execution Plan — Sawt AI MVP

**Version:** 1.0  
**Last Updated:** 2026-03-12  
**Owner:** CTO / Engineering Lead  
**Target Launch:** T+16 weeks from start of execution

---

## Table of Contents

1. [MVP Scope](#1-mvp-scope)
2. [Task Breakdown by Workstream](#2-task-breakdown-by-workstream)
3. [Dependency Graph](#3-dependency-graph)
4. [Parallel Workstream Tracks](#4-parallel-workstream-tracks)
5. [Definition of Done](#5-definition-of-done)
6. [Launch Checklist](#6-launch-checklist)
7. [Risk Mitigation](#7-risk-mitigation)

---

## 1. MVP Scope

Phase 1 delivers the minimal viable commercial product: a fully-functional Arabic Voice AI platform that developers can sign up for, integrate, and pay for.

### 1.1 In Scope

| Component | Description |
|-----------|-------------|
| **API Gateway** | Kong-based gateway with rate limiting, auth enforcement, request routing |
| **Auth Service** | WorkOS integration — email/password, Google OAuth, API key management |
| **TTS Service** | Arabic text-to-speech REST API + streaming WebSocket. MSA + Egyptian dialect. 10 standard voices. |
| **STT Service** | Arabic speech-to-text REST API + streaming WebSocket. MSA + Egyptian dialect. |
| **Voice Management** | Upload, list, delete voice assets. Basic profile metadata. |
| **Instant Voice Cloning** | 30-second sample → cloned voice. Maximum 5 cloned voices per account. |
| **Usage Metering** | Character/second tracking, per-request metering, 1-minute rollup |
| **Billing** | Stripe integration — subscription plans (Free, Starter, Growth), usage-based overage, invoices |
| **Python SDK** | Official Python SDK v1.0, generated + hand-polished, published to PyPI |
| **TypeScript SDK** | Official TypeScript/JavaScript SDK v1.0, published to npm |
| **Documentation** | API reference (auto-generated), quickstart guides, SDK docs, cookbook examples |
| **Web Console** | TTS/STT playground, voice management UI, API key management, usage dashboard |

### 1.2 Out of Scope (Phase 2+)

| Component | Target Phase |
|-----------|-------------|
| Agent Engine (real-time conversational AI) | Phase 2 |
| Meeting Service (multi-participant audio) | Phase 3 |
| Additional dialects (Gulf, Levantine, Moroccan) | Phase 2 |
| Enterprise SSO / SAML | Phase 2 |
| Custom model fine-tuning | Phase 3 |
| Go SDK | Phase 2 |
| Mobile SDKs (iOS, Android) | Phase 3 |

---

## 2. Task Breakdown by Workstream

**Complexity Legend:** S (0.5–1 day) | M (1–3 days) | L (3–7 days) | XL (7–14 days)

---

### Workstream A: Infrastructure & Platform

| ID | Task | Complexity | Dependencies | Assignee Role |
|----|------|-----------|--------------|---------------|
| A-1 | EKS cluster setup (2 regions: us-east-1, me-south-1), node groups, VPC, subnets, NAT | L | — | DevOps/SRE |
| A-2 | Terraform modules: EKS, RDS, DynamoDB, ElastiCache, S3, ECR | L | A-1 | DevOps/SRE |
| A-3 | ArgoCD setup + GitOps repo structure | M | A-1 | DevOps/SRE |
| A-4 | Kong API Gateway deployment + base configuration | M | A-1 | DevOps/SRE |
| A-5 | Observability stack: Prometheus, Grafana, Loki, Tempo | L | A-1 | DevOps/SRE |
| A-6 | GPU node group setup (A10G Spot), NVIDIA device plugin | M | A-1 | DevOps/SRE |
| A-7 | CI/CD pipeline (GitHub Actions → ECR → ArgoCD) | M | A-3 | DevOps/SRE |
| A-8 | Secrets management (AWS Secrets Manager + External Secrets Operator) | M | A-1 | DevOps/SRE |
| A-9 | SQS queues: TTS jobs, STT jobs, metering events | S | A-2 | DevOps/SRE |
| A-10 | DynamoDB tables: voices, jobs, usage, api-keys, sessions | M | A-2 | Backend Lead |
| A-11 | CloudFront CDN setup for audio delivery (audio.sawt.ai) | M | A-2 | DevOps/SRE |
| A-12 | WAF rules + DDoS protection (AWS Shield Standard) | M | A-4, A-11 | DevOps/SRE |
| A-13 | DNS setup: sawt.ai, api.sawt.ai, app.sawt.ai, audio.sawt.ai | S | A-4 | DevOps/SRE |
| A-14 | SSL certificates (ACM) for all domains | S | A-13 | DevOps/SRE |

---

### Workstream B: Control Plane (Platform API + Auth + Billing)

| ID | Task | Complexity | Dependencies | Assignee Role |
|----|------|-----------|--------------|---------------|
| B-1 | FastAPI project scaffold: structure, middleware, error handling, logging | M | — | Backend Lead |
| B-2 | WorkOS integration: email auth, Google OAuth, JWT token issuance | L | B-1 | Backend Lead |
| B-3 | API key management: create, rotate, delete, hash storage | M | B-2, A-10 | Backend Lead |
| B-4 | Tenant model + multi-tenancy middleware (tenant isolation) | M | B-2 | Backend Lead |
| B-5 | Rate limiting middleware (per API key, per tenant tier) | M | B-4, A-10 | Backend Lead |
| B-6 | Usage metering service: consume SQS events, update DynamoDB | L | A-9, A-10 | Backend Lead |
| B-7 | Stripe integration: products, prices, subscriptions, webhooks | L | B-4 | Backend Lead |
| B-8 | Billing API: subscription management, invoice retrieval, plan upgrade/downgrade | L | B-7 | Backend Lead |
| B-9 | Usage quota enforcement (check quota before TTS/STT, reject if exhausted) | M | B-6, B-7 | Backend Lead |
| B-10 | Admin API: tenant management, feature flags, usage overrides | L | B-4 | Backend Lead |
| B-11 | OpenAPI spec generation + Swagger UI | S | B-1 | Backend Lead |
| B-12 | Platform API unit tests (80% coverage) | L | B-1–B-10 | Backend Lead |
| B-13 | Platform API integration tests | M | B-12, A-2 | Backend Lead |

---

### Workstream C: TTS Service

| ID | Task | Complexity | Dependencies | Assignee Role |
|----|------|-----------|--------------|---------------|
| C-1 | TTS model selection, evaluation (Arabic MOS testing across 3 candidate models) | L | — | ML Platform Lead |
| C-2 | VLLM/custom inference server setup for selected TTS model | L | C-1, A-6 | ML Platform Lead |
| C-3 | Arabic text preprocessing pipeline (normalization, diacritics, SSML handling) | L | C-1 | ML Platform Lead |
| C-4 | TTS Service FastAPI scaffold + worker consumer | M | C-2, A-9 | ML Platform Lead |
| C-5 | REST API: POST /tts/synthesize (async job-based) | M | C-4 | ML Platform Lead |
| C-6 | Streaming API: WebSocket /tts/stream | L | C-4 | ML Platform Lead |
| C-7 | Audio format conversion: PCM → MP3/WAV/OGG (ffmpeg) | M | C-4 | ML Platform Lead |
| C-8 | S3 upload + CDN URL generation for completed jobs | M | C-4, A-11 | ML Platform Lead |
| C-9 | 10 standard Arabic voice profiles (voice IDs, metadata, sample audio) | M | C-2 | ML Platform Lead |
| C-10 | Instant voice cloning pipeline (30s sample → clone) | XL | C-2 | ML Platform Lead |
| C-11 | Voice validation: quality check on uploaded samples | M | C-10 | ML Platform Lead |
| C-12 | Metering event emission (characters synthesized per request) | S | C-5, A-9 | ML Platform Lead |
| C-13 | TTS Service unit + integration tests | L | C-5–C-12 | ML Platform Lead |

---

### Workstream D: STT Service

| ID | Task | Complexity | Dependencies | Assignee Role |
|----|------|-----------|--------------|---------------|
| D-1 | STT model selection + evaluation (Whisper Large v3 vs. fine-tuned alternatives) | M | — | ML Platform Lead |
| D-2 | Whisper inference server setup (faster-whisper or whisper.cpp) | L | D-1, A-6 | ML Platform Lead |
| D-3 | Arabic language model fine-tuning for improved WER (MSA + Egyptian) | XL | D-1 | ML Platform Lead |
| D-4 | STT Service FastAPI scaffold + worker consumer | M | D-2, A-9 | ML Platform Lead |
| D-5 | REST API: POST /stt/transcribe (async, file upload) | M | D-4 | ML Platform Lead |
| D-6 | Streaming API: WebSocket /stt/stream (real-time transcription) | L | D-4 | ML Platform Lead |
| D-7 | Speaker diarization support (basic, 2-speaker) | L | D-2 | ML Platform Lead |
| D-8 | Metering event emission (audio seconds transcribed) | S | D-5, A-9 | ML Platform Lead |
| D-9 | STT Service unit + integration tests | L | D-5–D-8 | ML Platform Lead |

---

### Workstream E: Web Console (Frontend)

| ID | Task | Complexity | Dependencies | Assignee Role |
|----|------|-----------|--------------|---------------|
| E-1 | Next.js 14 project setup: TypeScript, Tailwind, i18n (ar/en), RTL support | M | — | Frontend Lead |
| E-2 | Design system: components, Arabic typography, RTL layout primitives | L | E-1 | Frontend Lead |
| E-3 | Auth flows: login, signup, OAuth, password reset | L | E-1, B-2 | Frontend Lead |
| E-4 | TTS Playground: text input, voice picker, audio player, export | L | E-1, C-5 | Frontend Lead |
| E-5 | STT Playground: file upload, recording, transcript display | L | E-1, D-5 | Frontend Lead |
| E-6 | Voice Management: list voices, upload sample, clone voice, delete | L | E-1, C-9, C-10 | Frontend Lead |
| E-7 | API Key Management: create, view, rotate, delete API keys | M | E-1, B-3 | Frontend Lead |
| E-8 | Usage Dashboard: charts (characters used, audio minutes), quota indicator | L | E-1, B-6 | Frontend Lead |
| E-9 | Billing UI: plan selector, Stripe Checkout integration, invoice list | L | E-1, B-8 | Frontend Lead |
| E-10 | Settings: profile, account, notification preferences | M | E-1, B-4 | Frontend Lead |
| E-11 | Responsive design + mobile optimization | M | E-2–E-10 | Frontend Lead |
| E-12 | RTL visual regression tests (Percy) | M | E-1–E-10 | Frontend Lead |
| E-13 | Playwright E2E test suite | L | E-3–E-10 | Frontend Lead |

---

### Workstream F: SDK & Developer Experience

| ID | Task | Complexity | Dependencies | Assignee Role |
|----|------|-----------|--------------|---------------|
| F-1 | OpenAPI spec finalization (all Platform API + TTS + STT endpoints) | M | B-11, C-5, D-5 | SDK/DX Lead |
| F-2 | Python SDK generation (openapi-generator) + hand-polish | L | F-1 | SDK/DX Lead |
| F-3 | Python SDK: async support, streaming helpers, retry logic | M | F-2 | SDK/DX Lead |
| F-4 | Python SDK tests (unit + staging integration) | M | F-3 | SDK/DX Lead |
| F-5 | Python SDK PyPI packaging + CI publish pipeline | S | F-4 | SDK/DX Lead |
| F-6 | TypeScript SDK generation + hand-polish | L | F-1 | SDK/DX Lead |
| F-7 | TypeScript SDK: streaming support, type safety review | M | F-6 | SDK/DX Lead |
| F-8 | TypeScript SDK tests | M | F-7 | SDK/DX Lead |
| F-9 | TypeScript SDK npm packaging + CI publish pipeline | S | F-8 | SDK/DX Lead |
| F-10 | API reference docs (Mintlify) auto-generated from OpenAPI | M | F-1 | SDK/DX Lead |
| F-11 | Quickstart guide: TTS (Python, TypeScript, cURL) | M | F-5, F-9 | SDK/DX Lead |
| F-12 | Quickstart guide: STT (Python, TypeScript, cURL) | M | F-5, F-9 | SDK/DX Lead |
| F-13 | Quickstart guide: Voice Cloning | M | F-5, F-9 | SDK/DX Lead |
| F-14 | Cookbook: 5 Arabic use-case examples (chatbot, IVR, audiobook, etc.) | L | F-11–F-13 | SDK/DX Lead |
| F-15 | Postman collection + public workspace | M | F-1 | SDK/DX Lead |

---

## 3. Dependency Graph

```mermaid
graph TD
    A1[A-1: EKS Cluster] --> A2[A-2: Terraform Modules]
    A1 --> A3[A-3: ArgoCD / GitOps]
    A1 --> A4[A-4: Kong Gateway]
    A1 --> A5[A-5: Observability Stack]
    A1 --> A6[A-6: GPU Node Group]
    A2 --> A9[A-9: SQS Queues]
    A2 --> A10[A-10: DynamoDB Tables]
    A2 --> A11[A-11: CloudFront CDN]
    A3 --> A7[A-7: CI/CD Pipeline]
    A4 --> A12[A-12: WAF]
    A4 --> A13[A-13: DNS Setup]
    A13 --> A14[A-14: SSL Certs]

    B1[B-1: FastAPI Scaffold] --> B2[B-2: WorkOS Auth]
    B2 --> B3[B-3: API Key Mgmt]
    B2 --> B4[B-4: Tenant Model]
    B4 --> B5[B-5: Rate Limiting]
    A9 --> B6[B-6: Usage Metering]
    A10 --> B6
    B4 --> B7[B-7: Stripe]
    B7 --> B8[B-8: Billing API]
    B6 --> B9[B-9: Quota Enforcement]
    B7 --> B9
    B1 --> B11[B-11: OpenAPI Spec]

    C1[C-1: Model Selection] --> C2[C-2: Inference Server]
    A6 --> C2
    C1 --> C3[C-3: Text Preprocessing]
    C2 --> C4[C-4: TTS Service Scaffold]
    A9 --> C4
    C4 --> C5[C-5: REST API]
    C4 --> C6[C-6: Streaming WS]
    C4 --> C7[C-7: Audio Conversion]
    C4 --> C8[C-8: S3 Upload]
    A11 --> C8
    C2 --> C9[C-9: Standard Voices]
    C2 --> C10[C-10: Voice Cloning]
    C10 --> C11[C-11: Voice Validation]
    C5 --> C12[C-12: Metering Events]
    A9 --> C12

    D1[D-1: STT Model] --> D2[D-2: Whisper Server]
    A6 --> D2
    D1 --> D3[D-3: Fine-tuning]
    D2 --> D4[D-4: STT Scaffold]
    A9 --> D4
    D4 --> D5[D-5: REST API]
    D4 --> D6[D-6: Streaming WS]
    D5 --> D8[D-8: Metering Events]

    B11 --> F1[F-1: OpenAPI Finalize]
    C5 --> F1
    D5 --> F1
    F1 --> F2[F-2: Python SDK Gen]
    F2 --> F3[F-3: Python SDK Polish]
    F3 --> F4[F-4: Python SDK Tests]
    F4 --> F5[F-5: PyPI Publish]
    F1 --> F6[F-6: TS SDK Gen]
    F6 --> F7[F-7: TS SDK Polish]
    F7 --> F8[F-8: TS SDK Tests]
    F8 --> F9[F-9: npm Publish]
    F5 --> F11[F-11: Quickstart TTS]
    F9 --> F11
    F5 --> F12[F-12: Quickstart STT]
    F9 --> F12

    style A1 fill:#ff9900,color:#000
    style B2 fill:#ff9900,color:#000
    style C1 fill:#ff9900,color:#000
    style C10 fill:#ff6666,color:#000
    style D3 fill:#ff6666,color:#000
    style F1 fill:#ff9900,color:#000
```

*Orange = critical path nodes. Red = highest-risk tasks (longest duration, most dependencies).*

---

## 4. Parallel Workstream Tracks

The following Gantt illustrates how workstreams run in parallel. Weeks are numbered from project kick-off.

```mermaid
gantt
    title Phase 1 MVP — 16-Week Execution Plan
    dateFormat  YYYY-MM-DD
    axisFormat  W%W

    section Infrastructure (SRE)
    EKS + Terraform + VPC          :a1, 2026-03-16, 2w
    ArgoCD + CI/CD + Observability :a2, after a1, 1w
    GPU nodes + CDN + WAF + DNS    :a3, after a1, 1w
    Hardening + load test env      :a4, 2026-05-04, 2w

    section Control Plane (Backend)
    FastAPI + Auth + WorkOS        :b1, 2026-03-23, 2w
    API Keys + Tenant + Rate Limit :b2, after b1, 1w
    Stripe Billing + Quota         :b3, after b2, 2w
    Usage Metering + Admin API     :b4, after b2, 2w
    Testing (unit + integration)   :b5, after b3, 1w

    section TTS Service (ML)
    Model evaluation + selection   :c1, 2026-03-16, 2w
    Inference server + text prep   :c2, after c1, 2w
    REST API + Streaming WS        :c3, after c2, 1w
    Standard voices + metering     :c4, after c3, 1w
    Voice cloning pipeline         :c5, after c2, 3w
    TTS testing                    :c6, after c5, 1w

    section STT Service (ML)
    Model eval + Whisper setup     :d1, 2026-03-23, 2w
    Fine-tuning (MSA + Egyptian)   :d2, 2026-03-23, 4w
    REST API + Streaming WS        :d3, after d1, 2w
    Diarization + metering + tests :d4, after d3, 1w

    section Frontend (Frontend)
    Next.js + Design System + i18n :e1, 2026-03-16, 2w
    Auth UI + TTS Playground       :e2, after e1, 2w
    STT Playground + Voice Mgmt    :e3, after e2, 1w
    API Keys + Usage + Billing UI  :e4, after e3, 2w
    E2E tests + RTL visual tests   :e5, after e4, 1w
    Polish + accessibility         :e6, after e5, 1w

    section SDK & DX (SDK Lead)
    OpenAPI finalize               :f1, 2026-05-04, 1w
    Python SDK + TypeScript SDK    :f2, after f1, 2w
    SDK tests + publish            :f3, after f2, 1w
    Docs + quickstarts + cookbook  :f4, after f3, 2w

    section Integration & Launch
    Full integration testing       :g1, 2026-06-01, 1w
    Load testing (k6)              :g2, after g1, 1w
    Security review                :g3, after g1, 1w
    Soft launch (private beta)     :g4, after g2, 1w
    Public launch                  :milestone, 2026-07-06, 0d
```

---

## 5. Definition of Done

Phase 1 MVP is complete and ready for public launch when **all** of the following are true:

### 5.1 Functional Completeness

- [ ] All in-scope API endpoints are implemented, documented, and return correct responses
- [ ] TTS: REST + streaming APIs functional for MSA and Egyptian Arabic; 10 standard voices available
- [ ] STT: REST + streaming APIs functional for MSA and Egyptian Arabic; WER <10% on MSA benchmark
- [ ] Voice Cloning: 30-second sample → working cloned voice, quality score >3.5 MOS
- [ ] Auth: Email/password, Google OAuth, API key authentication all functional
- [ ] Billing: Stripe subscriptions live; Free/Starter/Growth plans with correct limits; invoice generation working
- [ ] Usage metering: Characters and audio-seconds tracked per API key; usage visible in dashboard
- [ ] Web Console: All screens functional in both Arabic (RTL) and English (LTR)
- [ ] Python SDK v1.0 published to PyPI; TypeScript SDK v1.0 published to npm

### 5.2 Quality Gates

- [ ] Unit test coverage ≥ 80% across all services
- [ ] All integration tests passing in staging
- [ ] All E2E tests passing in staging
- [ ] No open Critical or High security vulnerabilities (Snyk + Trivy)
- [ ] OWASP ZAP scan: zero High or Critical findings
- [ ] Load test passed: TTS p95 TTFB <200ms, TTS p95 full latency <2s at 200 concurrent users

### 5.3 Operational Readiness

- [ ] Monitoring dashboards configured for all services
- [ ] Alerting rules configured (PagerDuty integration)
- [ ] On-call runbooks written for top 10 alert scenarios
- [ ] Incident response process documented and practiced
- [ ] Data backup and recovery procedures tested
- [ ] GDPR/data residency requirements met for GCC region

### 5.4 Documentation

- [ ] API reference complete (all endpoints, request/response schemas, error codes)
- [ ] Quickstart guides published (TTS, STT, Voice Cloning)
- [ ] SDK README and examples complete
- [ ] Changelog published

---

## 6. Launch Checklist

### Infrastructure
- [ ] EKS cluster in 2 regions (us-east-1 + me-south-1) operational
- [ ] Auto-scaling configured and tested (GPU and CPU node groups)
- [ ] CDN configured for audio delivery; cache-control headers correct
- [ ] WAF rules active; DDoS protection enabled
- [ ] Database backups automated (DynamoDB point-in-time, Postgres daily)
- [ ] Secrets rotation automated

### Security
- [ ] External security review / penetration test completed
- [ ] All OWASP ZAP High/Critical findings resolved
- [ ] Snyk/Trivy: zero High/Critical CVEs in deployed images
- [ ] Tenant isolation verified (cross-tenant access tests passing)
- [ ] Rate limiting tested and functional
- [ ] Stripe webhook signature verification active

### Load Testing
- [ ] Steady-state load test passed at 200 concurrent users
- [ ] Ramp-up test passed (0 → 500 VUs, all SLIs maintained)
- [ ] Spike test passed (10× traffic burst, graceful degradation)
- [ ] Auto-scaling validated under ramp and spike profiles

### Documentation & DX
- [ ] API reference published at docs.sawt.ai
- [ ] All quickstart guides reviewed by a developer outside the team
- [ ] Postman collection published
- [ ] Status page (status.sawt.ai) configured

### Billing
- [ ] Stripe live keys configured (not test keys)
- [ ] All plans tested in Stripe test mode end-to-end
- [ ] Upgrade/downgrade flows tested
- [ ] Invoice PDF generation tested
- [ ] Free tier limits enforced correctly

### Monitoring
- [ ] Grafana dashboards for all services
- [ ] Uptime monitors (UptimeRobot) on API + web console
- [ ] Error rate alerts tuned (no false positives in 48h dry run)
- [ ] PagerDuty escalation policy configured

---

## 7. Risk Mitigation

### R1: Voice Cloning Quality Falls Short

**Risk**: Instant voice cloning from 30-second samples may not meet the >3.5 MOS quality bar for Arabic voices.

**Mitigation**:
- Evaluate 3 cloning models in parallel (C-1) before committing to one
- Define fallback: reduce clone fidelity claims in marketing, offer 3-minute sample option
- If no model meets quality bar by Week 8, descope cloning from Phase 1 and ship as beta feature

### R2: GPU Spot Instance Availability

**Risk**: A10G Spot instances may not be available in me-south-1 (Bahrain) at launch time.

**Mitigation**:
- Pre-purchase 1-year Savings Plan for minimum capacity (4× A10G) in both regions
- Fallback: On-Demand A10G instances (higher cost, always available)
- Multi-AZ spot diversification across a1p, g5 instance families

### R3: Arabic STT Fine-Tuning Duration (D-3 is XL)

**Risk**: Fine-tuning Arabic STT model takes longer than 4 weeks, delaying STT launch.

**Mitigation**:
- Start fine-tuning immediately (Day 1 of project)
- Ship with base Whisper Large v3 if fine-tuning misses deadline; fine-tuned model hot-deployed post-launch
- Communicate WER targets clearly in beta docs

### R4: Stripe Integration Complexity in GCC

**Risk**: Stripe may have limited payment method coverage in GCC; some enterprise customers may require local payment rails (MADA, SADAD, Fawry).

**Mitigation**:
- Phase 1: Stripe credit card only (covers international + GCC developers)
- Phase 2: Add Stripe's MENA payment methods
- Accept manual invoicing for first 5 enterprise customers

### R5: Scope Creep from Stakeholders

**Risk**: Feature requests mid-sprint could derail the 16-week timeline.

**Mitigation**:
- Scope is locked for Phase 1 with written sign-off
- All new feature requests go to Phase 2 backlog by default
- Weekly scope review: PM + CTO must both approve any Phase 1 scope change
- 2-week buffer built into Weeks 15–16 for unexpected blockers
