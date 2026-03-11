---
sidebar_position: 3
title: "Risk Register"
---

# Risk Register — Sawt AI Arabic Voice Platform

**Version:** 1.0  
**Last Updated:** 2026-03-12  
**Owner:** CTO / CEO  
**Review Cadence:** Monthly (first Monday of each month)

---

## Table of Contents

1. [Risk Scoring Methodology](#1-risk-scoring-methodology)
2. [Risk Matrix](#2-risk-matrix)
3. [Technical Risks](#3-technical-risks)
4. [Business Risks](#4-business-risks)
5. [Operational Risks](#5-operational-risks)
6. [Top 5 Mitigation Plans](#6-top-5-mitigation-plans)
7. [Risk Review Process](#7-risk-review-process)

---

## 1. Risk Scoring Methodology

**Probability:** L = Low (<20%), M = Medium (20–60%), H = High (>60%)  
**Impact:** L = Low (minor inconvenience), M = Medium (significant delay or revenue loss), H = High (business-threatening)  

**Risk Score = Probability × Impact:**

| | Low Impact | Medium Impact | High Impact |
|---|---|---|---|
| **High Prob** | 🟡 Medium (3) | 🔴 High (6) | 🔴 Critical (9) |
| **Medium Prob** | 🟢 Low (2) | 🟡 Medium (4) | 🔴 High (6) |
| **Low Prob** | 🟢 Low (1) | 🟢 Low (2) | 🟡 Medium (3) |

**Status:** Open | Mitigated | Closed | Accepted

---

## 2. Risk Matrix

| ID | Risk | Category | Prob | Impact | Score | Owner | Status |
|----|------|----------|------|--------|-------|-------|--------|
| T-1 | GPU supply / availability in GCC region | Technical | H | H | 🔴 9 | CTO / SRE | Open |
| T-2 | Arabic dialect model quality below target WER | Technical | M | H | 🔴 6 | ML Lead | Open |
| T-3 | Streaming latency targets unachievable at scale | Technical | M | H | 🔴 6 | ML Lead | Open |
| T-4 | Voice cloning quality insufficient for Arabic | Technical | M | M | 🟡 4 | ML Lead | Open |
| T-5 | Auto-scaling lag causing SLI breaches during spikes | Technical | M | M | 🟡 4 | SRE | Open |
| T-6 | DynamoDB hot partition under metering write load | Technical | L | H | 🟡 3 | Backend Lead | Open |
| T-7 | Data loss during multi-region failover | Technical | L | H | 🟡 3 | SRE | Open |
| T-8 | WebSocket connection limits on API Gateway | Technical | M | M | 🟡 4 | SRE | Open |
| B-1 | ElevenLabs launches native Arabic support | Business | M | H | 🔴 6 | CEO | Open |
| B-2 | Pricing model misaligned with market expectations | Business | M | M | 🟡 4 | CEO | Open |
| B-3 | Slow enterprise sales cycles delay revenue | Business | H | M | 🔴 6 | CEO | Open |
| B-4 | GCC regulatory changes (data localization laws) | Business | L | H | 🟡 3 | CEO / CTO | Open |
| B-5 | Low developer adoption of SDKs / platform | Business | M | H | 🔴 6 | SDK Lead | Open |
| O-1 | Key person dependency (ML Lead departure) | Operational | M | H | 🔴 6 | CEO | Open |
| O-2 | AWS vendor lock-in limiting cost negotiation | Operational | L | M | 🟢 2 | CTO | Accepted |
| O-3 | Stripe withdrawal from GCC market | Operational | L | H | 🟡 3 | CEO | Open |
| O-4 | Security breach / voice data exfiltration | Operational | L | H | 🟡 3 | CTO | Open |
| O-5 | WorkOS pricing increase or service disruption | Operational | L | M | 🟢 2 | Backend Lead | Accepted |
| O-6 | Compliance gap (PDPL Saudi Arabia) | Operational | M | H | 🔴 6 | CEO / CTO | Open |
| O-7 | Burnout / retention in small Phase 1 team | Operational | M | M | 🟡 4 | CEO | Open |

---

## 3. Technical Risks

### T-1: GPU Supply / Availability in GCC Region
AWS me-south-1 (Bahrain) has limited GPU instance availability compared to us-east-1. Spot A10G instances may be unavailable for weeks at a time, forcing fallback to On-Demand pricing that significantly increases COGS.

**Current Status:** Open  
**Mitigation:** See Section 6.1

---

### T-2: Arabic Dialect Model Quality Below Target WER
Fine-tuned Arabic STT models may not achieve <15% WER across all supported dialects (Gulf, Levantine) by Phase 1 launch. Current off-the-shelf Whisper achieves 12–18% WER on dialect data.

**Current Status:** Open  
**Mitigation:** See Section 6.2

---

### T-3: Streaming Latency Targets Unachievable at Scale
The p95 TTFB target of 200ms for TTS streaming requires sub-100ms inference initialization. Under concurrent load (200+ simultaneous streams), GPU batching increases latency beyond acceptable thresholds.

**Current Status:** Open  
**Mitigation:** See Section 6.3

---

### T-4: Voice Cloning Quality Insufficient for Arabic
Arabic voice cloning is technically more challenging than English due to phonetic complexity and limited training data. 30-second samples may be insufficient for high-quality Arabic voice capture.

**Current Status:** Open  
**Mitigation:** Fall back to 60-second samples if MOS < 3.5 on 30-second clones. Clearly communicate quality expectations in documentation. Offer refunds for clones below quality threshold.

---

### T-5: Auto-Scaling Lag During Traffic Spikes
GPU node provisioning takes 3–5 minutes (node startup + model load). During sudden traffic spikes, requests may queue or fail before new capacity comes online.

**Current Status:** Open  
**Mitigation:** Maintain minimum 20% headroom on GPU capacity. Pre-warm scale-out using predictive scaling (scheduled spikes for known events). Implement request queuing with aggressive retries before returning 503.

---

### T-6: DynamoDB Hot Partition Under Metering Write Load
Metering events written per API request may concentrate on a small number of partition key prefixes (tenant IDs), causing DynamoDB hot partitions and throttling.

**Current Status:** Open  
**Mitigation:** Shard metering writes using composite partition keys (tenantId#shardN). Batch writes using SQS buffering (aggregate 100 events per DynamoDB write). Monitor ConsumedWriteCapacityUnits per partition.

---

### T-7: Data Loss During Multi-Region Failover
DynamoDB Global Tables eventual consistency window (typically <1 second) creates a small potential for data loss during forced regional failover.

**Current Status:** Open  
**Mitigation:** Use DynamoDB conditional writes with idempotency keys for all financial and metering records. Accept <1-second eventual consistency for non-critical data (job status, cache). Document RPO clearly in SLA.

---

### T-8: WebSocket Connection Limits on API Gateway
AWS API Gateway has a 10-minute WebSocket connection timeout and 128 KB message limit. These constraints affect STT streaming sessions longer than 10 minutes.

**Current Status:** Open  
**Mitigation:** Implement WebSocket re-connect protocol with session resumption. Use AWS NLB + direct WebSocket to EKS (bypass API Gateway) for streaming endpoints. Already planned in networking architecture.

---

## 4. Business Risks

### B-1: ElevenLabs Launches Native Arabic Support
ElevenLabs is the dominant TTS player globally. If they launch a competitive Arabic product, Sawt AI's TTS differentiation narrows significantly.

**Current Status:** Open  
**Mitigation:** See Section 6.4

---

### B-2: Pricing Model Misaligned with Market
Developer pricing sensitivity in GCC/MENA markets may differ from US/EU benchmarks. If per-character pricing is too high relative to perceived value, adoption stalls.

**Current Status:** Open  
**Mitigation:** Beta launch at 20% below intended pricing to validate elasticity. Run A/B pricing test with 3 price points during beta. Track conversion rate by plan and cohort. Monthly pricing review for first 6 months.

---

### B-3: Slow Enterprise Sales Cycles
Large telcos, banks, and government customers in GCC typically have 6–18 month procurement cycles. Relying on enterprise revenue to hit Year 1 ARR targets creates cash flow risk.

**Current Status:** Open  
**Mitigation:** Build a strong self-serve developer funnel (PLG) to generate predictable monthly recurring revenue. Target SMB developers first (faster sales cycle). Enterprise pipeline as upside, not baseline.

---

### B-4: GCC Regulatory Changes — Data Localization
Saudi Arabia's PDPL and UAE data protection frameworks are evolving. New requirements for voice data localization (data must stay in-country) could require costly infrastructure changes.

**Current Status:** Open  
**Mitigation:** Deploy me-south-1 (Bahrain) as GCC data residency region from Day 1. Monitor PDPL developments via local legal counsel. Architecture supports single-region data tenancy — implement per-tenant region lock before Phase 2.

---

### B-5: Low Developer Adoption of SDKs / Platform
If the developer experience is poor (unclear docs, SDK bugs, confusing pricing), growth will be organic and slow, burning runway before achieving product-market fit.

**Current Status:** Open  
**Mitigation:** Invest heavily in DX from Day 1 (F-10 through F-15). Recruit 20 beta developers before public launch. Conduct weekly user interviews with beta developers. Track "time to first synthesis" as North Star DX metric — target < 5 minutes.

---

## 5. Operational Risks

### O-1: Key Person Dependency — ML Lead Departure
The ML Platform Lead holds deep institutional knowledge of Arabic model fine-tuning pipelines, voice cloning architecture, and GPU infrastructure. Departure would severely delay Phase 2.

**Current Status:** Open  
**Mitigation:** See Section 6.5

---

### O-2: AWS Vendor Lock-in
Deep use of EKS, DynamoDB, SQS, and S3 creates switching costs. However, this is accepted risk — AWS offers best GPU availability in the region and migration cost is not worth avoiding at this stage.

**Current Status:** Accepted  
**Rationale:** Multi-cloud strategy deferred to Phase 4 when scale justifies the engineering investment.

---

### O-3: Stripe Withdrawal from GCC Market
Stripe's GCC expansion is relatively recent. Political or regulatory changes could cause Stripe to exit the market, requiring emergency payment provider migration.

**Current Status:** Open  
**Mitigation:** Architect billing service with pluggable payment provider interface. Evaluate Moyasar (Saudi) and Telr (UAE) as backup providers. Ensure Stripe can process in USD from US entity to avoid GCC regulatory dependency.

---

### O-4: Security Breach / Voice Data Exfiltration
Voice cloning and biometric voice data is highly sensitive. A breach exposing customer voice samples would be catastrophic reputationally and legally.

**Current Status:** Open  
**Mitigation:** Encrypt all voice data at rest (AES-256) and in transit (TLS 1.3). Per-tenant S3 bucket policies. Audit all access to voice data. Quarterly penetration testing. Incident response plan with 72-hour breach notification procedure per GDPR/PDPL.

---

### O-5: WorkOS Pricing Increase or Service Disruption
WorkOS is used for authentication. A pricing increase or service outage directly impacts our auth availability.

**Current Status:** Accepted  
**Rationale:** WorkOS pricing is fixed under contract. Fallback plan: JWT auth can be implemented in-house within 2 sprints if needed. Risk is low-impact given contract terms.

---

### O-6: Compliance Gap — Saudi PDPL
Saudi Arabia's Personal Data Protection Law (PDPL) imposes strict requirements on processing personal data (including voice biometrics) of Saudi residents. Non-compliance risks fines and market access restrictions.

**Current Status:** Open  
**Mitigation:** Engage Saudi legal counsel for PDPL gap assessment before Phase 1 public launch. Classify voice data as sensitive biometric data. Implement consent collection in onboarding flow. Appoint Data Protection Officer equivalent.

---

### O-7: Team Burnout During Phase 1 Crunch
A 16-week MVP sprint with a team of 10 carrying high workload creates burnout risk, especially for ML engineers handling both model work and production ops.

**Current Status:** Open  
**Mitigation:** No-crunch policy: 45-hour max work week enforced by CEO. On-call rotation distributes operational burden. Two-week buffer in schedule for unexpected issues. Celebrate milestones (team dinners at major sprint completions).

---

## 6. Top 5 Mitigation Plans

### 6.1 GPU Supply / Availability in GCC (T-1)

**Risk Score:** 🔴 Critical (9)

| Action | Owner | Timeline |
|--------|-------|----------|
| Purchase 1-year EC2 Savings Plan for 8× A10G in me-south-1 | SRE Lead | Week 1 |
| Configure Spot fleet with capacity-optimized strategy across a1p, g5, p3 families | SRE Lead | Week 2 |
| Set up cross-region fallback: if me-south-1 GPU unavailable, route to eu-west-1 with data residency flag | CTO | Week 4 |
| Monitor GPU spot interruption rate weekly; escalate if >30% interruption rate | SRE Lead | Ongoing |
| Maintain 2× On-Demand A10G instances as permanent floor (cost: ~$1,200/month) | SRE Lead | Launch |

**Contingency:** If GPU availability in me-south-1 remains critical at launch, route GCC customers to eu-west-3 (Paris) with explicit data residency disclosure in ToS until capacity improves.

---

### 6.2 Arabic Dialect Model Quality (T-2)

**Risk Score:** 🔴 High (6)

| Action | Owner | Timeline |
|--------|-------|----------|
| Evaluate 5 base models in Week 1 on dialect benchmark dataset | ML Lead | Week 1 |
| Start fine-tuning immediately on best candidate (don't wait for perfect data) | ML Lead | Week 1 |
| Source additional dialect training data from 3 providers (Common Voice, MASC, proprietary) | ML Lead | Week 2 |
| Define per-dialect WER gate: launch only dialects meeting target | ML Lead + CTO | Week 8 |
| Communicate clearly in docs: supported dialects and known limitations | SDK Lead | Launch |

**Contingency:** Launch Phase 1 with MSA + Egyptian only. Expand to Gulf/Levantine in Phase 2 with fine-tuned models. Do not over-promise dialect support in marketing materials.

---

### 6.3 Streaming Latency Targets (T-3)

**Risk Score:** 🔴 High (6)

| Action | Owner | Timeline |
|--------|-------|----------|
| Prototype TTFB optimization: model warm-up, predictive preloading, output streaming | ML Lead | Week 4 |
| Benchmark TTFB under 1, 50, 200, 500 concurrent streams by Week 6 | ML Lead + SRE | Week 6 |
| Implement request-level GPU pinning (avoid cold model loads per request) | ML Lead | Week 5 |
| If TTFB p95 > 300ms at 200 VUs, explore model quantization (INT8) | ML Lead | Week 8 |
| Accept 250ms TTFB p95 as Phase 1 launch target if 200ms unachievable | CTO | Week 10 |

**Contingency:** Adjust SLI target in documentation from <200ms to <250ms for Phase 1. Communicate improvement roadmap. This is acceptable at launch with commitment to meet 200ms by Phase 2.

---

### 6.4 ElevenLabs Arabic Launch (B-1)

**Risk Score:** 🔴 High (6)

| Action | Owner | Timeline |
|--------|-------|----------|
| Monitor ElevenLabs product announcements weekly (set up competitive intelligence) | CEO | Ongoing |
| Differentiate on: Arabic dialect depth, GCC data residency, pricing for MENA market | CEO + CTO | Pre-launch |
| Build Arabic-specific features ElevenLabs won't prioritize (SSML, dialect mixing, cultural adaptation) | ML Lead | Phase 2 |
| Establish strategic partnerships with 3 GCC enterprise customers before public launch | CEO | Week 12 |
| Build community moat: Arabic developer forum, Arabic voice library marketplace | SDK Lead | Phase 2 |

**Contingency:** If ElevenLabs ships Arabic at comparable quality, pivot positioning toward enterprise GCC (data residency, compliance, dedicated infra) — a segment ElevenLabs will be slow to serve properly.

---

### 6.5 Key Person Dependency — ML Lead (O-1)

**Risk Score:** 🔴 High (6)

| Action | Owner | Timeline |
|--------|-------|----------|
| Require all ML pipeline code to be fully documented and reviewed by a second ML engineer | CTO | Phase 1 |
| Cross-train ML Engineer 1 and ML Engineer 2 on all pipeline components | ML Lead | Phase 1 |
| Write runbooks for all model deployment, retraining, and incident response procedures | ML Lead | Phase 1 |
| Competitive compensation package + 4-year vesting with 1-year cliff | CEO | Hiring |
| Promote ML Engineer 1 to co-lead after 6 months if performing well | CEO + ML Lead | Month 6 |

**Contingency:** If ML Lead departs during Phase 1, ML Engineer 1 assumes interim lead role. Immediately begin search for replacement. CTO takes hands-on ML involvement for bridge period.

---

## 7. Risk Review Process

### 7.1 Monthly Review Cadence

On the **first Monday of each month**, the following agenda is followed in a 60-minute risk review meeting:

1. **(10 min)** Review all 🔴 Critical and High risks — any status changes?
2. **(20 min)** Review open mitigation actions — are they on track?
3. **(15 min)** New risk identification — any new risks from the past month?
4. **(10 min)** Risk scoring updates — has probability or impact changed?
5. **(5 min)** Escalations — any risks requiring board-level awareness?

**Attendees:** CEO, CTO, all technical leads

### 7.2 Escalation Criteria

A risk is escalated to board level when:
- Risk score is 🔴 Critical (9) AND mitigation is not working
- A risk event has materialized (realized risk)
- Financial impact exceeds $100K or 3 months of runway
- Regulatory risk with potential market access implications

### 7.3 Risk Event Response

When a risk materializes into an incident:

```
Risk Event Detected
       │
       ▼
Immediate notification: CTO + CEO within 1 hour
       │
       ▼
Incident commander assigned (CTO for technical, CEO for business)
       │
       ▼
Mitigation plan activated (from this register)
       │
       ▼
Daily status update until resolved
       │
       ▼
Post-mortem written within 5 business days
       │
       ▼
Risk register updated: status → Mitigated or Closed
```

### 7.4 Risk Register Ownership

| Risk Category | Owner | Deputy |
|--------------|-------|--------|
| Technical | CTO | Backend Lead / ML Lead |
| Business | CEO | CTO |
| Operational | CEO | CTO |

The risk register is stored in Notion and version-controlled in the `docs/10-delivery/` directory. All changes are committed to git for audit trail.
