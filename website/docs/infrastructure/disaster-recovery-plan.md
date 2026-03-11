---
sidebar_position: 4
title: "Disaster Recovery Plan"
---

# Disaster Recovery Plan

**Platform:** Sawt AI — Arabic Voice AI  
**Version:** 1.0  
**Last Updated:** 2026-03-12  
**Classification:** Internal — Engineering & Operations  
**Related Documents:** [HLD: Infrastructure Architecture](../02-architecture/infrastructure-architecture.md) · [HLD: Security Architecture](../02-architecture/security-architecture.md) · [ADR-004: Database Strategy](../03-adrs/ADR-004-database-strategy.md) · [Observability Strategy](./observability-strategy.md) · [GPU Serving Architecture](./gpu-serving-architecture.md)

---

## 1. DR Objectives (RPO / RTO)

Recovery Point Objective (RPO) is the maximum acceptable data loss. Recovery Time Objective (RTO) is the maximum acceptable downtime.

### 1.1 Targets by Data Tier

| Data Tier | Examples | RPO Target | RTO Target | Backup Mechanism |
|-----------|---------|-----------|-----------|-----------------|
| **Transactional (hot)** | Aurora PostgreSQL — workspaces, voices, API keys | < 1 hour | < 2 hours | Continuous WAL + PITR |
| **Transactional (event sourcing)** | DynamoDB — metering events, audit log | < 1 hour | < 2 hours | DynamoDB PITR + daily snapshots |
| **Cache / Ephemeral** | ElastiCache Redis — sessions, rate limits, TTS cache | N/A (rebuild) | < 5 minutes | Rebuild from source of truth |
| **Audio Files (user-generated)** | S3 — synthesised audio, voice cloning samples | < 24 hours | < 4 hours | Cross-region S3 replication |
| **Model Artefacts** | S3 — Triton model repository | < 24 hours | < 1 hour | Cross-region S3 replication |
| **Search Index** | OpenSearch — voice library search | N/A (rebuild) | < 2 hours | Rebuild from Aurora source |
| **Configuration** | AWS Parameter Store, Secrets Manager | < 1 hour | < 30 minutes | Cross-region replication |
| **Log Archive** | S3 — structured logs, audit trail | < 24 hours | < 4 hours | Cross-region S3 replication |

### 1.2 Platform-Level Availability Target

| Tier | SLO | DR Classification |
|------|-----|------------------|
| API (control plane, TTS, STT) | 99.9% monthly | Active HA (multi-AZ) |
| Voice cloning, agents | 99.5% monthly | Active HA (multi-AZ) |
| Batch (SFX, music, dubbing) | 99.0% monthly | Best-effort, queue-based |
| Admin / Dashboard | 99.0% monthly | Best-effort |

---

## 2. Failure Scenarios

### 2.1 Scenario Matrix

| Scenario | Probability | Impact | Primary Mitigation | DR Action |
|----------|-------------|--------|-------------------|-----------|
| Single AZ failure | Medium | Partial degradation | Multi-AZ EKS + ALB | Automatic failover |
| Full region failure (us-east-1) | Low | Complete outage | Planned active-passive | DNS failover to eu-west-1 |
| Aurora primary instance failure | Medium | Brief write disruption | Aurora Multi-AZ replica | Auto-failover < 60s |
| Aurora data corruption | Very Low | Data loss risk | PITR, backups | Point-in-time restore |
| GPU cluster failure | Low | Inference unavailable | KEDA scale-out on new nodes | Node replacement + warm-up |
| SQS/EventBridge outage | Very Low | Async processing delay | Dead-letter queues | Manual re-drive after recovery |
| DDoS attack | Medium | Latency degradation | AWS Shield + WAF + rate limiting | Escalate to AWS support |
| Data breach / credential leak | Low | Security incident | Vault rotation, least-privilege | Security runbook (§4.5) |
| S3 object deletion (accidental) | Low | Audio file loss | S3 Versioning + Object Lock | Restore from version |
| Third-party LLM API outage | Medium | Agent runtime degraded | Multi-provider fallback | Switch to secondary LLM |

---

## 3. Backup Strategy

### 3.1 Aurora PostgreSQL

```mermaid
flowchart LR
    subgraph Primary["us-east-1 — Primary"]
        AuroraPrimary[Aurora Primary\nWriter Instance]
        AuroraReplica[Aurora Read Replica\nSame AZ fallback]
        AuroraBackup[Automated Backups\nContinuous WAL to S3]
    end

    subgraph Secondary["eu-west-1 — DR"]
        AuroraGlobal[Aurora Global DB\nRead Replica <1s replication lag]
    end

    subgraph Snapshots["Snapshot Retention"]
        DailySnap[Daily Snapshots\n35-day retention]
        WeeklyExport[Weekly Export to S3\n1-year cold storage]
    end

    AuroraPrimary -->|WAL streaming| AuroraReplica
    AuroraPrimary -->|Global DB log shipping| AuroraGlobal
    AuroraPrimary --> AuroraBackup
    AuroraBackup --> DailySnap
    AuroraBackup --> WeeklyExport
```

- **Continuous backup:** Aurora continuously backs up WAL to S3 (no performance impact)
- **PITR window:** 35 days — can restore to any second within the last 35 days
- **Aurora Global Database:** Read replica in `eu-west-1` with < 1 second replication lag. Promotable to writer in < 1 minute for region failover.
- **Snapshots:** Manual snapshot before every major deployment or migration

### 3.2 DynamoDB (Metering & Audit)

- **PITR enabled** on all production tables — continuous backup, restore to any point in last 35 days
- **Daily on-demand backups** exported to S3 for long-term retention (90 days hot, 2 years cold via S3 lifecycle)
- **Streams:** DynamoDB Streams fed into Kinesis Firehose → S3 for real-time export (additional PITR safety net)

### 3.3 Amazon S3 (Audio Files, Model Artefacts)

| Bucket | Versioning | Object Lock | Cross-Region Replication | Lifecycle |
|--------|-----------|-------------|--------------------------|-----------|
| `sawt-audio-output` | Enabled | No | Yes → eu-west-1 | Delete after 30d (user audio) |
| `sawt-voice-samples` | Enabled | COMPLIANCE 30d | Yes → eu-west-1 | Retain per consent record |
| `sawt-model-repo` | Enabled | No | Yes → eu-west-1 | Retain 90d min |
| `sawt-logs-archive` | Enabled | COMPLIANCE 7yr | Yes → eu-west-1 | S3 Glacier after 90d |
| `sawt-migrations` | Enabled | No | Yes → eu-west-1 | Indefinite |

### 3.4 ElastiCache Redis

Redis is **not backed up for DR purposes** — all data in Redis is either:
- A cache that can be rebuilt from Aurora/DynamoDB on restart
- A rate-limit counter that can be reset without data loss
- A session token that can be re-issued

Redis clusters use **Multi-AZ** with automatic failover (replica promotion in < 60 seconds). On full region failure, new Redis clusters are provisioned from scratch.

---

## 4. Recovery Procedures

### 4.1 Runbook: Single AZ Failure

**Trigger:** AWS AZ health dashboard shows AZ-specific outage.  
**Expected impact:** Up to 1/3 of pod capacity lost; ALB continues routing to healthy AZs.  
**RTO:** Automatic, < 10 minutes.

```
Step 1: Confirm via AWS Health Dashboard + Grafana availability panel
Step 2: Verify ALB is routing only to healthy AZ targets (ALB target group health)
Step 3: Verify EKS Cluster Autoscaler is provisioning replacement nodes in healthy AZs
        → kubectl get nodes -l topology.kubernetes.io/zone
Step 4: Check Aurora — if primary was in affected AZ, automatic failover to replica
        → aws rds describe-db-clusters --query 'DBClusters[0].ReaderEndpoint'
Step 5: Monitor KEDA scaling: GPU inference pods should scale up in healthy AZs
Step 6: Communicate status update to internal stakeholders (see §7)
Step 7: Document in incident log
```

### 4.2 Runbook: Full Region Failure (us-east-1)

**Trigger:** Multiple AZ failures OR AWS declares region-level outage.  
**Expected impact:** Complete service unavailability until DNS failover.  
**RTO:** < 2 hours.

```mermaid
flowchart TD
    Detect[Incident detected\nAll AZs unreachable] --> Declare[Declare P1 Incident\nPage on-call + CTO]
    Declare --> VerifyGlobal[Verify Aurora Global DB\neu-west-1 replica is healthy]
    VerifyGlobal --> PromoteAurora[Promote eu-west-1 Aurora replica\nto writer instance]
    PromoteAurora --> VerifyEKS[Verify eu-west-1 EKS cluster\nis pre-provisioned and healthy]
    VerifyEKS --> ScaleUp[Scale up eu-west-1 services\nfrom min=0 to operational level]
    ScaleUp --> S3Validate[Validate S3 cross-region replication\naudio files accessible in eu-west-1]
    S3Validate --> DNSSwitch[Update Route 53 health check\nfailover to eu-west-1 ALB]
    DNSSwitch --> Smoke[Run smoke tests against\neu-west-1 endpoints]
    Smoke --> Comms[Post status page update\n"Service restored in secondary region"]
    Comms --> Monitor[Monitor for 60 minutes\nbefore declaring recovery complete]
```

**Detailed Steps:**
```
Step 1: Confirm region failure (not AZ-level) via AWS Health + PagerDuty
Step 2: Page CTO and VP Engineering. Activate incident bridge call.
Step 3: Promote Aurora Global DB replica:
        aws rds failover-global-cluster --global-cluster-identifier sawt-global \
          --target-db-cluster-identifier sawt-aurora-eu-west-1
Step 4: Update application configuration (Secrets Manager replication should already be active)
Step 5: Scale up eu-west-1 EKS node groups (they run at min=1 for pre-warming):
        kubectl scale deployment --all -n prod --replicas=2 (temporary scale-up)
Step 6: Verify S3 cross-region replication is current:
        aws s3 ls s3://sawt-audio-output-eu-west-1/
Step 7: Update Route 53 failover record:
        Automatic if Route 53 health checks are configured (target: < 60s DNS propagation)
Step 8: Validate critical paths: TTS synthesis, API auth, billing
Step 9: Notify customers via status page and email
Estimated total: 60-90 minutes manual effort, 90-120 minutes total RTO
```

### 4.3 Runbook: Aurora Data Corruption

**Trigger:** Data integrity check fails, or accidental mass-update/delete detected.  
**RTO:** < 2 hours. **RPO:** < 1 hour (worst case).

```
Step 1: Immediately stop all write traffic to affected Aurora cluster
        → Feature flag: disable API writes at Kong level
Step 2: Identify corruption scope:
        → Query audit logs in DynamoDB audit table
        → Identify earliest affected timestamp
Step 3: Create Aurora snapshot of current (corrupted) state as evidence
Step 4: Initiate PITR restore to timestamp immediately BEFORE corruption:
        aws rds restore-db-cluster-to-point-in-time \
          --source-db-cluster-identifier sawt-aurora-prod \
          --db-cluster-identifier sawt-aurora-restored-{timestamp} \
          --restore-to-time {ISO-8601-timestamp}
Step 5: Validate restored cluster data integrity with QA queries
Step 6: Update application connection strings to restored cluster
Step 7: Re-enable write traffic
Step 8: Replay any metering events from DynamoDB that occurred after corruption point
Step 9: Customer impact assessment and communication
```

### 4.4 Runbook: GPU Cluster Failure

**Trigger:** All GPU pods in `gpu-inference-standard` node group become unavailable.  
**RTO:** < 30 minutes (node replacement) or immediate (fallback queue).

```
Step 1: Check KEDA ScaledObjects and Cluster Autoscaler logs:
        kubectl logs -n kube-system deployment/cluster-autoscaler
Step 2: Identify root cause: node failure, spot interruption wave, or NVIDIA driver crash
Step 3: If spot interruption wave:
        → KEDA will trigger on-demand replacement automatically
        → Monitor: kubectl get nodes --watch
Step 4: If persistent node failure (hardware):
        → Cordon and drain affected nodes: kubectl drain {node} --ignore-daemonsets
        → Cluster Autoscaler will provision replacement
Step 5: If NVIDIA driver crash (Xid error):
        → kubectl delete pod {gpu-pod} — force pod eviction and reschedule
        → If systemic: cordon node, file AWS support ticket for hardware investigation
Step 6: Monitor model warm-up: readiness probes must pass before traffic resumes
Step 7: SQS queues will buffer requests during outage — verify queue depth processing resumes
```

### 4.5 Runbook: Data Breach / Credential Compromise

```
Step 1: IMMEDIATELY rotate affected credentials:
        → API key: aws secretsmanager rotate-secret --secret-id sawt/prod/...
        → If customer API keys: invoke bulk API key revocation for affected scope
        → If JWT signing key: rotate via Control Plane admin endpoint
Step 2: Revoke all active sessions: flush Redis session store (targeted, not full flush)
Step 3: Enable enhanced logging (DEBUG level, 100% sampling) for affected services
Step 4: Engage AWS Security Hub and GuardDuty for breach scope analysis
Step 5: Isolate affected services if data exfiltration is ongoing:
        → Kong: block affected workspace IDs
        → WAF: geo-block if source is identified
Step 6: Preserve forensic evidence:
        → Snapshot all RDS instances
        → Export relevant CloudTrail logs
        → Capture live process memory if compromised container is identified
Step 7: Notify CISO and legal team
Step 8: Customer notification per GDPR/PDPL requirements (within 72 hours for GCC)
```

### 4.6 Runbook: DDoS Attack

```
Step 1: AWS Shield Advanced automatically mitigates volumetric L3/L4 attacks
Step 2: For L7 (application-layer) DDoS:
        → AWS WAF rate limiting rules activate automatically (threshold: 2000 req/5min per IP)
        → Kong rate limiting: per-workspace and per-IP limits enforce at application layer
Step 3: Engage AWS DDoS Response Team (DRT) via AWS Support if Shield Advanced is active
Step 4: Increase WAF sensitivity and enable geo-restrictions if attack is regionally concentrated
Step 5: Scale up ALB capacity: ALB pre-warming request to AWS support
Step 6: Monitor error budget — DDoS may trigger P2 alert before P1 if mitigation is effective
Step 7: Post-incident: review WAF rules, consider CloudFront distribution for API endpoints
```

---

## 5. Multi-AZ High Availability (Current Architecture)

```mermaid
graph TB
    subgraph Region["AWS us-east-1"]
        subgraph AZ_A["Availability Zone A"]
            EKS_A[EKS Node Group A<br/>2x g5.xlarge + 3x c6i.2xlarge]
            Aurora_Primary[Aurora Primary<br/>Writer]
            Redis_Primary[ElastiCache Primary]
        end
        subgraph AZ_B["Availability Zone B"]
            EKS_B[EKS Node Group B<br/>2x g5.xlarge + 3x c6i.2xlarge]
            Aurora_Replica[Aurora Read Replica<br/>Auto-failover target]
            Redis_Replica[ElastiCache Replica]
        end
        subgraph AZ_C["Availability Zone C"]
            EKS_C[EKS Node Group C<br/>1x g5.xlarge + 2x c6i.2xlarge]
            Aurora_Replica2[Aurora Read Replica 2]
        end
        ALB2[Application Load Balancer<br/>Cross-AZ routing]
        EKS_CP[EKS Control Plane<br/>Managed multi-AZ]
    end

    ALB2 --> EKS_A & EKS_B & EKS_C
    Aurora_Primary -->|sync replication| Aurora_Replica
    Aurora_Primary -->|async| Aurora_Replica2
    Redis_Primary -->|async replication| Redis_Replica
```

**Automatic failover behaviour:**

| Component | Failover Trigger | Failover Time | Impact |
|-----------|-----------------|---------------|--------|
| Aurora Writer | Primary instance failure | < 60 seconds | Brief write errors during failover |
| ElastiCache Primary | Primary node failure | < 60 seconds | Cache miss spike (tolerable) |
| EKS Pod | Node failure | 30–90 seconds | Kubernetes reschedules pod |
| ALB Target | Health check failure (2 consecutive) | < 30 seconds | Transparent to clients |

---

## 6. Future Multi-Region Architecture (Active-Passive)

**Phase 2 (12-month roadmap):** Active-passive multi-region deployment for data residency compliance (GCC/Saudi Arabia PDPL, EU GDPR).

```mermaid
graph LR
    subgraph Global["Global Traffic Management"]
        R53[Route 53\nLatency-based + health check routing]
        CF[CloudFront\nEdge caching for static assets]
    end

    subgraph US["us-east-1 — Primary (Americas)"]
        US_ALB[ALB]
        US_EKS[EKS Cluster]
        US_Aurora[Aurora Global DB\nPrimary Writer]
        US_S3[S3 Audio + Models]
    end

    subgraph EU["eu-west-1 — Secondary (Europe)"]
        EU_ALB[ALB]
        EU_EKS[EKS Cluster\n(standby, min replicas)]
        EU_Aurora[Aurora Global DB\nRead Replica → Promotable]
        EU_S3[S3 Cross-Region\nReplicated]
    end

    subgraph GCC["me-south-1 Bahrain — GCC/MENA"]
        GCC_ALB[ALB]
        GCC_EKS[EKS Cluster\n(active for GCC workspaces)]
        GCC_Aurora[Aurora Cluster\nGCC-isolated (data residency)]
        GCC_S3[S3 me-south-1\nAudio data stays in GCC]
    end

    R53 -->|GCC workspaces| GCC_ALB
    R53 -->|EU workspaces| EU_ALB
    R53 -->|US workspaces| US_ALB
    R53 -->|DR failover| EU_ALB

    US_Aurora -->|Global replication| EU_Aurora
    US_S3 -->|CRR| EU_S3
```

**Data Residency Design:**
- GCC workspace data (voice samples, audio) stored exclusively in `me-south-1`
- EU workspace data stored exclusively in `eu-west-1`
- Cross-region replication is **not applied** for residency-restricted data
- Aurora Global Database used only for configuration/metadata sharing; customer audio data stays regional

**DNS Failover:**
Route 53 health checks poll each region's `/health/deep` endpoint every 10 seconds. If 3 consecutive checks fail, failover record is automatically activated. TTL on failover records: 60 seconds.

---

## 7. Communication Plan

### 7.1 Status Page

Public status page at **status.sawt.ai** (powered by Atlassian Statuspage) with:
- Per-service status indicators (Operational / Degraded / Outage)
- Active incident banners with timestamps
- Historical uptime metrics (90 days)
- Subscription for email/SMS/Slack notifications

### 7.2 Incident Severity Classification

| Level | Definition | Internal Response | Customer Communication |
|-------|-----------|------------------|----------------------|
| **P1 — Critical** | Complete API outage or > 5% error rate sustained > 5m | Immediate all-hands, CTO paged | Status page update within 15m; email to all customers |
| **P2 — Major** | Partial degradation, SLO at risk, single service down | On-call team, escalate in 30m | Status page update within 30m; email to affected customers |
| **P3 — Minor** | Performance degradation, no customer impact yet | On-call team, normal hours | Status page update within 2h (if customer-visible) |
| **P4 — Informational** | Non-customer-facing issues, single-AZ events | Ticket created | None |

### 7.3 Incident Communication Template

```
Subject: [SAWT STATUS UPDATE] {Incident Title} — {P1/P2} — {Status}

Summary:
We are currently investigating {brief description of impact}.

Impact:
- Affected services: {TTS / STT / Voice Cloning / All}
- Affected regions: {us-east-1 / eu-west-1 / GCC}
- Estimated customers affected: {%}

Current Status:
{Investigating | Identified | Monitoring | Resolved}

Timeline:
{HH:MM UTC} — Incident detected
{HH:MM UTC} — Root cause identified: {description}
{HH:MM UTC} — Mitigation applied
{HH:MM UTC} — Monitoring recovery

Next Update:
We will provide an update by {HH:MM UTC}.

We apologise for any disruption and are committed to resolving this quickly.
— Sawt AI Operations Team
```

### 7.4 Stakeholder Notification Matrix

| Stakeholder | P1 | P2 | P3 |
|-------------|----|----|-----|
| On-call engineer | PagerDuty immediate | PagerDuty 15m | Slack |
| Engineering leads | PagerDuty escalation | Slack | Jira ticket |
| CTO | PagerDuty | Email | Weekly digest |
| Customer Success | Email | Email | Slack |
| Enterprise customers | Phone + Email | Email | Email |
| Public status page | Update within 15m | Update within 30m | Update within 2h |

---

## 8. DR Testing

### 8.1 Quarterly DR Drills

| Exercise | Frequency | Scope | Success Criteria |
|----------|-----------|-------|-----------------|
| Aurora PITR restore to staging | Monthly | Database | Restore completes within RTO, data integrity verified |
| AZ failure simulation (Chaos) | Quarterly | Full cluster | Service continues, latency < 2× baseline, no data loss |
| Region failover tabletop | Quarterly | Full team | All runbooks executed, team familiar with procedures |
| Region failover live test (future) | Semi-annual | Production read-only | DNS failover completes, reads served from secondary |
| GPU cluster replacement | Quarterly | Triton namespace | Pods reschedule, warm-up completes within SLO |
| Credential rotation drill | Monthly | Secrets | All services continue with rotated credentials |

### 8.2 Chaos Engineering with Litmus Chaos

Litmus Chaos experiments are run in the **staging** environment on a weekly schedule:

```yaml
# LitmusChaos experiment — pod failure
apiVersion: litmuschaos.io/v1alpha1
kind: ChaosEngine
metadata:
  name: pod-failure-tts
  namespace: staging
spec:
  appinfo:
    appns: staging
    applabel: app=tts-service
  experiments:
    - name: pod-delete
      spec:
        components:
          env:
            - name: TOTAL_CHAOS_DURATION
              value: "120"      # 2 minutes
            - name: CHAOS_INTERVAL
              value: "30"       # Delete a pod every 30s
            - name: FORCE
              value: "false"
```

| Chaos Experiment | Staging | Production | Expected Outcome |
|-----------------|---------|------------|-----------------|
| Pod deletion (random) | Weekly | Never | Service continues, KEDA replaces |
| Node failure (AZ-specific) | Monthly | Never | ALB reroutes, CA provisions new node |
| Network latency injection | Monthly | Never | Timeouts handled gracefully |
| Aurora connection failure | Quarterly | Never | Connection pool retries succeed |
| S3 API throttle | Monthly | Never | Retry backoff handles gracefully |

### 8.3 DR Metrics and Tracking

After each DR exercise, document:
- Actual RTO vs target RTO
- Actual RPO vs target RPO
- Steps that deviated from runbook
- Action items for runbook improvement

Results stored in the `sawt-dr-records` Confluence space with quarterly reviews at engineering all-hands.

---

## 9. Data Retention Policies

### 9.1 Retention Policy Table

| Data Category | Storage | Hot Retention | Cold Retention | Deletion |
|--------------|---------|--------------|----------------|---------|
| **Synthesised audio** | S3 | 30 days | — | Auto-deleted after 30d (S3 lifecycle) |
| **Voice cloning samples** | S3 | Duration of consent | — | Deleted on user revocation or account closure |
| **STT transcripts** | S3 + DynamoDB | 7 days | — | Auto-deleted (GDPR minimisation) |
| **Metering events** | DynamoDB | 90 days | 2 years (S3 Glacier) | Purged after 2 years |
| **Billing invoices** | Aurora | Indefinite | 7 years (archive) | Legal hold |
| **API access logs** | CloudWatch | 30 days | 1 year (S3 Standard-IA) | Purged after 1 year |
| **Audit logs** | CloudWatch + S3 | 90 days | 7 years (S3 Glacier Deep Archive) | Legal minimum |
| **System logs (DEBUG/INFO)** | CloudWatch | 7 days | — | Auto-expire |
| **Model artefacts** | S3 | 90 days (active versions) | Indefinite (archived) | Manual purge after 1 year |
| **User PII (workspace, profile)** | Aurora | Active account | — | 30 days post-account-deletion |
| **Trace data** | X-Ray | 30 days | — | Auto-expire |
| **Prometheus metrics** | Thanos S3 | 15 days (local) | 6 months (Thanos) | Auto-expire |

### 9.2 S3 Lifecycle Configuration Example

```json
{
  "Rules": [
    {
      "ID": "sawt-audio-output-lifecycle",
      "Status": "Enabled",
      "Filter": { "Prefix": "audio-output/" },
      "Expiration": { "Days": 30 },
      "NoncurrentVersionExpiration": { "NoncurrentDays": 7 }
    },
    {
      "ID": "sawt-metering-archive",
      "Status": "Enabled",
      "Filter": { "Prefix": "metering/" },
      "Transitions": [
        { "Days": 90, "StorageClass": "STANDARD_IA" },
        { "Days": 365, "StorageClass": "GLACIER" }
      ],
      "Expiration": { "Days": 730 }
    },
    {
      "ID": "sawt-audit-logs-deep-archive",
      "Status": "Enabled",
      "Filter": { "Prefix": "audit/" },
      "Transitions": [
        { "Days": 90, "StorageClass": "GLACIER" },
        { "Days": 365, "StorageClass": "DEEP_ARCHIVE" }
      ]
    }
  ]
}
```

### 9.3 Compliance Notes

- **PDPL (Saudi Arabia):** Customer data for GCC workspaces stored exclusively in `me-south-1`. Breach notification within 72 hours.
- **GDPR (EU):** EU workspace data in `eu-west-1`. Right to erasure supported via account deletion workflow (30-day grace period, then all PII purged).
- **CCPA:** US customer data deletion request support via Control Plane admin API.
- All retention policies reviewed annually with legal counsel.

---

## 10. Cross-References

- **ADR-004** — Database Strategy: Aurora Multi-AZ and DynamoDB PITR rationale
- **HLD: Infrastructure Architecture** §7 — Multi-AZ topology and Aurora Global Database
- **HLD: Security Architecture** §11 — Incident response and security controls
- **Observability Strategy** (this doc set) — Alert escalation, PagerDuty integration, incident detection
- **GPU Serving Architecture** (this doc set) — GPU cluster failure and Spot interruption handling
- **CI/CD Pipeline Design** (this doc set) — Rollback procedures

---

*Document maintained by the Sawt AI Platform Engineering team. This plan is reviewed and updated quarterly. DR drills are tracked in the Engineering Calendar. For incident response, refer to the on-call runbooks in Confluence.*
