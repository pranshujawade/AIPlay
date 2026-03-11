---
sidebar_position: 2
title: "CI/CD Pipeline Design"
---

# CI/CD Pipeline Design

**Platform:** Sawt AI — Arabic Voice AI  
**Version:** 1.0  
**Last Updated:** 2026-03-12  
**Related Documents:** [ADR-001: Monorepo vs Multi-repo](../03-adrs/ADR-001-monorepo-vs-multirepo.md) · [ADR-003: Model Serving Infrastructure](../03-adrs/ADR-003-model-serving-infrastructure.md) · [HLD: Infrastructure Architecture](../02-architecture/infrastructure-architecture.md) · [GPU Serving Architecture](./gpu-serving-architecture.md) · [SDK Strategy](../05-api-design/sdk-strategy.md)

---

## 1. Overview

Sawt AI uses a **trunk-based GitOps** delivery model:

- **CI** is handled by **GitHub Actions** — fast feedback on every push and pull request
- **CD** is handled by **ArgoCD** — declarative GitOps sync from a dedicated `infra` repo to EKS clusters
- **Container images** are stored in **Amazon ECR** with immutable tags
- **Monorepo change detection** is powered by **Turborepo** so only affected packages trigger build/test/deploy

The three deployment targets are:

| Environment | Trigger | Approval Required |
|-------------|---------|-------------------|
| `dev` | PR merge to `main` | None (auto) |
| `staging` | `main` branch CI passes | None (auto) |
| `production` | Staging soak + manual gate | Yes (Canary) |

---

## 2. Pipeline Architecture

```mermaid
flowchart TD
    subgraph Source["Source Control — GitHub"]
        PR[Pull Request]
        Main[main branch]
        InfraRepo[infra-gitops repo<br/>Helm values + manifests]
    end

    subgraph CI["GitHub Actions CI"]
        Turbo[Turborepo<br/>Change Detection]
        Lint[Lint & Format<br/>ESLint · Prettier · Ruff]
        Test[Unit + Integration Tests<br/>Jest · Pytest · Go test]
        Build[Docker Build<br/>multi-arch linux/amd64]
        Trivy[Trivy Container Scan<br/>CVE severity HIGH/CRITICAL]
        Snyk[Snyk SCA<br/>dependency vulnerabilities]
        ECR_Push[Push to ECR<br/>sha-tag + semver-tag]
        HelmUpdate[Update Helm values.yaml<br/>image.tag = sha]
    end

    subgraph CD["ArgoCD GitOps"]
        ArgoCD[ArgoCD<br/>watches infra-gitops repo]
        DevDeploy[Deploy → dev<br/>auto-sync]
        StagingDeploy[Deploy → staging<br/>auto-sync]
        ProdCanary[Deploy → production<br/>canary rollout 5→25→50→100%]
    end

    subgraph Special["Specialised Pipelines"]
        SDK[SDK Publishing Pipeline<br/>Fern generate + publish]
        DBMig[Database Migration Pipeline<br/>Flyway pre-deploy]
        ModelDeploy[GPU Model Deploy Pipeline<br/>S3 upload → Triton reload]
    end

    PR --> Turbo
    Turbo --> Lint
    Lint --> Test
    Test --> Build
    Build --> Trivy
    Build --> Snyk
    Trivy --> ECR_Push
    Snyk --> ECR_Push
    ECR_Push --> HelmUpdate
    HelmUpdate --> InfraRepo
    Main --> |merge triggers| CI

    InfraRepo --> ArgoCD
    ArgoCD --> DevDeploy
    DevDeploy -->|soak 10m| StagingDeploy
    StagingDeploy -->|manual approval| ProdCanary

    Main -->|OpenAPI diff| SDK
    Main -->|migration files changed| DBMig
    DBMig -->|migrations applied| StagingDeploy
    Main -->|model artefacts changed| ModelDeploy
```

---

## 3. Monorepo CI with Turborepo

**Decision:** ADR-001 chose a monorepo. With 15+ microservices, naïve CI (build everything on every commit) would be prohibitively slow. Turborepo's remote caching and dependency graph awareness solve this.

### 3.1 Repository Structure

```
sawt-platform/                    ← monorepo root
├── services/
│   ├── tts-service/               ← Node: @sawt/tts-service
│   ├── stt-service/               ← Node: @sawt/stt-service
│   ├── voice-cloning-service/
│   ├── control-plane/
│   ├── billing-service/
│   ├── agent-runtime/
│   └── ...
├── packages/
│   ├── common-proto/              ← Shared gRPC definitions
│   ├── auth-middleware/
│   └── telemetry/
├── sdks/
│   ├── python/
│   ├── typescript/
│   └── ...
├── infra/                         ← Helm charts (mirrored to infra-gitops)
├── turbo.json
└── .github/workflows/
```

### 3.2 Turborepo Task Pipeline

```json
// turbo.json
{
  "pipeline": {
    "lint": {
      "outputs": []
    },
    "test": {
      "dependsOn": ["^build"],
      "outputs": ["coverage/**"]
    },
    "build": {
      "dependsOn": ["^build"],
      "outputs": [".next/**", "dist/**"]
    },
    "docker:build": {
      "dependsOn": ["build"],
      "cache": false
    }
  }
}
```

`turbo run build test --filter=...[origin/main]` runs build and test **only for packages that changed relative to `origin/main`** and their dependents. A change to `common-proto` triggers all services that depend on it; a change to `billing-service` alone triggers only that service.

---

## 4. Pipeline Stages

### 4.1 Complete Stage Breakdown

```mermaid
sequenceDiagram
    participant Dev as Developer
    participant GH as GitHub
    participant GHA as GitHub Actions
    participant ECR2 as ECR
    participant IGSR as infra-gitops
    participant Argo as ArgoCD

    Dev->>GH: git push (feature branch)
    GH->>GHA: trigger PR workflow
    GHA->>GHA: 1. Turborepo change detection
    GHA->>GHA: 2. Lint (ESLint, Ruff, golangci-lint)
    GHA->>GHA: 3. Unit tests (Jest, Pytest, Go test)
    GHA->>GHA: 4. Integration tests (Testcontainers)
    GHA->>GHA: 5. Docker build (multi-stage, linux/amd64)
    GHA->>GHA: 6. Trivy scan — fail on CRITICAL CVEs
    GHA->>GHA: 7. Snyk SCA — fail on HIGH+ exploitable
    GHA-->>Dev: PR check results
    Dev->>GH: Merge PR to main
    GH->>GHA: trigger main workflow
    GHA->>ECR2: 8. docker push (sha tag + semver tag)
    GHA->>IGSR: 9. Update Helm values image.tag
    IGSR->>Argo: 10. ArgoCD detects diff → sync dev
    Argo-->>GHA: 11. Health check passes
    Argo->>Argo: 12. Auto-sync staging (after 10m soak)
    Note over Argo: Production requires manual gate
```

### 4.2 GitHub Actions Workflow (canonical)

```yaml
# .github/workflows/ci-cd.yml
name: CI/CD Pipeline
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  changes:
    runs-on: ubuntu-latest
    outputs:
      services: ${{ steps.filter.outputs.services }}
    steps:
      - uses: actions/checkout@v4
      - id: filter
        uses: dorny/paths-filter@v3
        with:
          filters: |
            services:
              - 'services/**'
              - 'packages/**'

  ci:
    needs: changes
    if: needs.changes.outputs.services == 'true'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Setup Node + Python + Go
        uses: ./.github/actions/setup-toolchain

      - name: Turborepo remote cache
        uses: dtinth/setup-github-actions-caching-for-turbo@v1

      - name: Lint
        run: npx turbo lint --filter=...[origin/main]

      - name: Unit tests
        run: npx turbo test --filter=...[origin/main]

      - name: Build Docker images
        run: npx turbo docker:build --filter=...[origin/main]

      - name: Trivy vulnerability scan
        uses: aquasecurity/trivy-action@master
        with:
          image-ref: ${{ env.IMAGE_REF }}
          severity: CRITICAL,HIGH
          exit-code: 1

      - name: Snyk container scan
        uses: snyk/actions/docker@master
        env:
          SNYK_TOKEN: ${{ secrets.SNYK_TOKEN }}

      - name: Push to ECR
        if: github.ref == 'refs/heads/main'
        run: |
          aws ecr get-login-password | docker login --username AWS \
            --password-stdin $ECR_REGISTRY
          docker push $ECR_REGISTRY/$SERVICE:${{ github.sha }}
          docker push $ECR_REGISTRY/$SERVICE:latest

      - name: Update Helm values (infra-gitops)
        if: github.ref == 'refs/heads/main'
        uses: peter-evans/create-pull-request@v6
        with:
          token: ${{ secrets.INFRA_GITOPS_TOKEN }}
          repository: sawt-ai/infra-gitops
          commit-message: "chore: bump $SERVICE to ${{ github.sha }}"
```

---

## 5. Environment Promotion

### 5.1 Promotion Flow

```mermaid
stateDiagram-v2
    [*] --> dev: PR merged to main\n(auto ArgoCD sync)
    dev --> StagingSoak: Dev health checks pass\n(10 min soak)
    StagingSoak --> staging: Auto-promote\n(ArgoCD sync)
    staging --> Approval: Staging soak passes\n(30 min smoke tests)
    Approval --> prod_canary5: Manual approval\n(engineering lead)
    prod_canary5 --> prod_canary25: 5% traffic · 15 min\nError rate + latency OK
    prod_canary25 --> prod_canary50: 25% traffic · 30 min
    prod_canary50 --> prod_full: 50% traffic · 30 min
    prod_full --> [*]: 100% traffic
    prod_canary5 --> Rollback: Automated rollback\n(error rate > 1%)
    prod_canary25 --> Rollback
    prod_canary50 --> Rollback
    Rollback --> staging
```

### 5.2 Production Canary via ArgoCD Rollouts

Production deployments use **Argo Rollouts** (an ArgoCD companion) for automated canary analysis:

```yaml
# Argo Rollout — tts-service (production)
apiVersion: argoproj.io/v1alpha1
kind: Rollout
metadata:
  name: tts-service
  namespace: prod
spec:
  strategy:
    canary:
      steps:
        - setWeight: 5
        - pause: {duration: 15m}
        - analysis:
            templates:
              - templateName: success-rate
            args:
              - name: service
                value: tts-service
        - setWeight: 25
        - pause: {duration: 30m}
        - setWeight: 50
        - pause: {duration: 30m}
        - setWeight: 100
      canaryMetadata:
        labels:
          role: canary
      stableMetadata:
        labels:
          role: stable

---
apiVersion: argoproj.io/v1alpha1
kind: AnalysisTemplate
metadata:
  name: success-rate
spec:
  metrics:
    - name: success-rate
      provider:
        prometheus:
          address: http://prometheus.monitoring:9090
          query: |
            sum(rate(http_requests_total{service="{{args.service}}",status!~"5.."}[5m]))
            /
            sum(rate(http_requests_total{service="{{args.service}}"}[5m]))
      successCondition: result[0] >= 0.99
      failureLimit: 2
```

---

## 6. SDK Publishing Pipeline

When the OpenAPI specification changes (detected by file diff), an automated pipeline generates, tests, and publishes multi-language SDKs via **Fern** (see [SDK Strategy](../05-api-design/sdk-strategy.md)).

```mermaid
flowchart LR
    Commit[API spec changed\nservices/control-plane/openapi.yaml]
    FernGen[Fern Generate\nfern generate --all]
    SDKTest[SDK Tests\npytest · Jest · Gradle]
    Publish[Publish SDKs]

    Commit --> FernGen
    FernGen --> SDKTest
    SDKTest -->|Python| PyPI[PyPI: sawt-ai]
    SDKTest -->|TypeScript| NPM[npm: @sawt-ai/sdk]
    SDKTest -->|Java| Maven[Maven Central]
    SDKTest -->|Go| GoPkg[go.pkg.dev/sawt-ai/go]
    SDKTest -->|Ruby| RubyGems[RubyGems: sawt-ai]
```

```yaml
# .github/workflows/sdk-publish.yml
name: SDK Publishing
on:
  push:
    branches: [main]
    paths:
      - 'services/control-plane/openapi.yaml'
      - 'fern/**'

jobs:
  sdk-publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: fern-api/setup-fern@v1
      - name: Generate SDKs
        run: fern generate --group production
        env:
          FERN_TOKEN: ${{ secrets.FERN_TOKEN }}
      - name: Test Python SDK
        run: pytest sdks/python/tests/ -v
      - name: Test TypeScript SDK
        run: cd sdks/typescript && npm test
      - name: Publish Python
        run: |
          cd sdks/python
          python -m build
          twine upload dist/* -u __token__ -p ${{ secrets.PYPI_TOKEN }}
      - name: Publish npm
        run: |
          cd sdks/typescript
          npm publish --access public
        env:
          NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
```

SDK versions follow **semver** automatically derived from OpenAPI spec version field. Breaking changes trigger a major version bump and human review gate.

---

## 7. Database Migration Pipeline

Database migrations are **always applied before** the new service version receives traffic. Flyway manages versioned SQL migrations.

```mermaid
sequenceDiagram
    participant GHA as GitHub Actions
    participant Flyway as Flyway Migration Job
    participant Aurora as Aurora PostgreSQL
    participant Argo2 as ArgoCD

    GHA->>Argo2: Helm values updated (new image SHA)
    Argo2->>Flyway: Apply Flyway Kubernetes Job (pre-sync hook)
    Flyway->>Aurora: flyway migrate (new .sql files)
    Aurora-->>Flyway: migrations applied
    Flyway-->>Argo2: Job completes (exit 0)
    Argo2->>Argo2: Continue sync — deploy new service pods
    Note over Aurora: Schema is forward-compatible\nold service version still works
```

Key rules enforced by pre-commit hook and CI lint:

1. **No destructive DDL without a deprecation period** — columns are NULLABLE before removal
2. **No DROP in the same PR** as the code that removes usage
3. **Flyway baseline** — initial schema versioned as `V001__baseline.sql`
4. **Migration file naming:** `V\{NNN\}__\{description\}.sql` — sequential, never reused

```yaml
# ArgoCD pre-sync hook for DB migrations
apiVersion: batch/v1
kind: Job
metadata:
  name: flyway-migrate
  annotations:
    argocd.argoproj.io/hook: PreSync
    argocd.argoproj.io/hook-delete-policy: BeforeHookCreation
spec:
  template:
    spec:
      containers:
        - name: flyway
          image: flyway/flyway:10-alpine
          args:
            - migrate
          envFrom:
            - secretRef:
                name: aurora-flyway-credentials
          volumeMounts:
            - name: migrations
              mountPath: /flyway/sql
      volumes:
        - name: migrations
          configMap:
            name: flyway-migrations
      restartPolicy: Never
```

---

## 8. GPU Model Deployment Pipeline

Audio model artefacts are managed separately from service code. Model updates follow a dedicated pipeline that uploads to S3 and triggers a **rolling Triton restart** (see also [GPU Serving Architecture §7](./gpu-serving-architecture.md)).

```mermaid
flowchart TD
    MLEng[ML Engineer\npushes model PR] --> GHA2[GitHub Actions\nmodel-deploy workflow]
    GHA2 --> Validate[Validate model artefacts\nformat, size, checksum]
    Validate --> S3Up[aws s3 cp model artefacts\ns3://sawt-model-repo/tts/v{N}/]
    S3Up --> HelmBump[Bump model version annotation\nin Helm values]
    HelmBump --> ArgoSync[ArgoCD sync\ntriton namespace]
    ArgoSync --> RollingRestart[kubectl rollout restart\ndeployment/tts-triton]
    RollingRestart --> WarmUp[New pods pull S3 artefacts\nwarm-up probes pass]
    WarmUp --> CanaryModel[5% traffic → new model pod\n15min canary analysis]
    CanaryModel -->|pass| FullRollout[Full rollout]
    CanaryModel -->|fail| RollbackModel[Rollback: helm rollback\nold model version]
```

```yaml
# .github/workflows/model-deploy.yml
name: GPU Model Deploy
on:
  push:
    branches: [main]
    paths:
      - 'models/**'

jobs:
  model-deploy:
    runs-on: ubuntu-latest
    environment: model-production  # requires manual approval
    steps:
      - uses: actions/checkout@v4

      - name: Validate model artefacts
        run: python scripts/validate_model.py models/

      - name: Upload to S3 model repository
        run: |
          MODEL_VERSION=$(cat models/VERSION)
          aws s3 sync models/ \
            s3://sawt-model-repo/${{ env.MODEL_TYPE }}/v${MODEL_VERSION}/ \
            --checksum-algorithm SHA256

      - name: Update Helm model version annotation
        run: |
          yq eval ".triton.modelVersion = \"${MODEL_VERSION}\"" \
            -i infra/charts/triton/values-prod.yaml

      - name: Trigger ArgoCD sync
        run: argocd app sync triton --timeout 300
```

---

## 9. Branch Strategy

Sawt AI uses **trunk-based development** to keep the main branch always releasable.

### 9.1 Branch Rules

| Branch | Protection Rules | Purpose |
|--------|-----------------|---------|
| `main` | Require 1 PR review, all CI must pass, no force-push | Production-ready trunk |
| `feature/*` | None | Short-lived feature branches (<3 days) |
| `hotfix/*` | Require 2 PR reviews | Emergency production fixes |
| `release/v*` | None (auto-created by semantic-release) | Release tagging |

### 9.2 Feature Flags for Incomplete Features

Features that span multiple PRs use **LaunchDarkly** feature flags to ship code safely:

```typescript
// Feature flag guard — new Arabic dialect model (in progress)
const useNewDialectModel = await ld.variation(
  'sawt.tts.gulf-dialect-v2',
  { key: workspace.id },
  false
);

const model = useNewDialectModel ? 'fastspeech2_ar_gulf_v2' : 'fastspeech2_ar_gulf_v1';
```

Flags are toggled via LaunchDarkly dashboard with per-workspace/percentage targeting, enabling A/B testing of new models before full rollout.

---

## 10. Rollback Strategy

### 10.1 Application Rollback (ArgoCD)

```bash
# Immediate rollback to previous Helm release
argocd app history tts-service
argocd app rollback tts-service <revision-id>

# Or via Helm directly
helm rollback tts-service 0 -n prod
```

ArgoCD rollback reverts the Git-tracked Helm values to the previous revision, triggering a new sync that redeploys the previous image SHA. The entire operation takes <2 minutes.

### 10.2 Database Migration Rollback

Flyway does **not** support automatic undo by default. Our procedure:

1. **Backward-compatible schema first** — new code always reads both old and new schema simultaneously for one release cycle
2. **Manual undo scripts** — every migration `VN__description.sql` has a paired `UN__description.sql` undo script
3. **Emergency rollback:** run `flyway undo -target=N-1` from the migration job with undo scripts mounted

### 10.3 GPU Model Rollback

```bash
# Rollback Triton model version via Helm
helm rollback triton 0 -n triton

# Or manually pin to specific model version in values.yaml
# triton.modelVersion: "14"  ← previous stable version
```

Previous model artefacts are never deleted from S3 (lifecycle policy: retain for 90 days minimum), guaranteeing rollback availability.

---

## 11. Secrets Management

No secrets are stored in code or Git at any time. Enforcement is multi-layered:

### 11.1 Layers

| Layer | Tool | Purpose |
|-------|------|---------|
| Pre-commit hook | `detect-secrets` | Block secrets from being committed |
| CI scan | `truffleHog` / `gitleaks` | Scan git history on every PR |
| Runtime (CI) | GitHub Actions Secrets | Build-time tokens (ECR, PyPI, Snyk) |
| Runtime (app) | AWS Secrets Manager | Database passwords, API keys |
| Runtime (k8s) | External Secrets Operator | Sync AWS Secrets Manager → k8s Secrets |
| Encryption | AWS KMS | Secrets encrypted at rest |

### 11.2 External Secrets Operator Flow

```mermaid
flowchart LR
    ASM[AWS Secrets Manager\nsawt/prod/tts-service/*] -->|sync every 1h| ESO[External Secrets Operator]
    ESO -->|create/update| KubeSec[Kubernetes Secret\ntts-service-secrets]
    KubeSec -->|mounted as env| Pod[tts-service Pod]
```

```yaml
# ExternalSecret — tts-service
apiVersion: external-secrets.io/v1beta1
kind: ExternalSecret
metadata:
  name: tts-service-secrets
  namespace: prod
spec:
  refreshInterval: 1h
  secretStoreRef:
    name: aws-secrets-manager
    kind: ClusterSecretStore
  target:
    name: tts-service-secrets
  data:
    - secretKey: OPENAI_API_KEY
      remoteRef:
        key: sawt/prod/tts-service/openai
        property: api_key
    - secretKey: DB_PASSWORD
      remoteRef:
        key: sawt/prod/aurora/tts-service
        property: password
```

GitHub Actions never have access to production secrets; they only push to ECR and update Helm values (image tags only).

---

## 12. Pipeline Observability

All pipeline executions emit structured events:

| Metric | Source | Dashboard |
|--------|--------|-----------|
| Pipeline success rate (7d rolling) | GitHub Actions API | Grafana: DORA metrics |
| Mean time to deploy (MTTD) | ArgoCD sync timestamps | Grafana: DORA metrics |
| Deployment frequency | ArgoCD event stream | Grafana: DORA metrics |
| Mean time to restore (MTTR) | PagerDuty + ArgoCD | Grafana: DORA metrics |
| Security scan fail rate | Trivy/Snyk results | GitHub Security tab |
| SDK publish lag (spec change → PyPI) | Workflow duration | Grafana: SDK metrics |

Target DORA metrics (6-month goal): Elite tier — deploy frequency daily, MTTD < 1 hour, MTTR < 1 hour, change failure rate < 5%.

---

## 13. Cross-References

- **ADR-001** — Monorepo vs Multi-repo: Turborepo rationale
- **ADR-003** — Model Serving Infrastructure: Triton rolling restart procedure
- **HLD: Infrastructure Architecture** §8 — EKS cluster topology, ArgoCD setup
- **SDK Strategy** — Fern generation pipeline details
- **GPU Serving Architecture** §7 — Model versioning and canary rollout
- **Observability Strategy** (this doc set) — Pipeline and DORA metrics dashboards
- **Disaster Recovery Plan** (this doc set) — Rollback and incident response

---

*Document maintained by the Sawt AI Platform Engineering team. Pipeline configuration questions: contact the DevOps guild.*
