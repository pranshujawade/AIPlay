---
sidebar_position: 1
title: "ADR-001: Monorepo vs Multi-Repo"
---

# ADR-001: Monorepo vs Multi-Repo Strategy

| Field | Value |
|-------|-------|
| **Status** | Accepted |
| **Date** | 2026-03-11 |
| **Author** | Platform Architecture Team |
| **Deciders** | CTO, VP Engineering, Lead Architects |
| **Consulted** | Engineering Team Leads, DevOps Lead |
| **Informed** | All Engineering Staff |

---

## Context

Sawt AI is building an Arabic-first Voice AI platform with multiple interconnected components: platform services (Python/Go), web console (Next.js), multi-language SDKs (Python, TypeScript, React, Swift, Kotlin, Flutter), documentation, and infrastructure code. Our team consists of 10-14 engineers and we are preparing for Series A funding with plans to scale from ~1,000 to 10,000+ concurrent users.

The repository structure decision is critical because it affects:
- Developer velocity and code sharing
- CI/CD pipeline complexity
- Cross-component refactoring safety
- SDK generation and versioning alignment
- Onboarding and code discovery

### Key Requirements

1. **Atomic Changes**: API changes must be coordinated with SDK updates and documentation
2. **Shared Code**: Common types, utilities, and proto definitions across services
3. **Unified Tooling**: Consistent linting, formatting, and build processes
4. **Scalable CI/CD**: Efficient builds that don't rebuild unchanged components
5. **Clear Ownership**: CODEOWNERS for different parts of the codebase
6. **ML Model Separation**: Training/experimentation code has different lifecycle and CI requirements

---

## Decision

We will adopt a **MONOREPO** strategy using **Turborepo** as the build system and workspace orchestrator.

### Repository Structure

```
sawt-ai/
├── apps/
│   ├── api/                    # Platform services (Python/Go)
│   ├── console/                # Web console (Next.js)
│   └── docs/                   # Documentation site
├── packages/
│   ├── sdks/
│   │   ├── python/             # Python SDK
│   │   ├── typescript/         # TypeScript/Node SDK
│   │   ├── react/              # React SDK
│   │   ├── swift/              # Swift SDK
│   │   ├── kotlin/             # Kotlin SDK
│   │   └── flutter/            # Flutter SDK
│   ├── shared/
│   │   ├── types/              # Shared TypeScript types
│   │   ├── proto/              # Protocol Buffer definitions
│   │   └── eslint-config/      # Shared ESLint configurations
│   └── ui/                     # Shared UI component library
├── infra/                      # Terraform/Pulumi infrastructure
└── turbo.json                  # Turborepo configuration
```

### ML Models Repository (Separate)

```
sawt-ai-models/                 # Separate repository
├── training/                   # Model training pipelines
├── experimentation/            # Jupyter notebooks, experiments
├── evaluation/                 # Model evaluation scripts
└── research/                   # Research prototypes
```

---

## Alternatives Considered

| Alternative | Pros | Cons | Verdict |
|-------------|------|------|---------|
| **Multi-repo** (one per service/SDK) | Clear boundaries, independent versioning, smaller clones | Cross-repo changes painful, dependency hell, drift between API/SDK versions | ❌ Rejected |
| **Polyrepo with shared libraries** | Some code sharing via npm/pip packages | Version synchronization complexity, circular dependency risks | ❌ Rejected |
| **Monorepo with Nx** | Excellent Angular/React support, great caching | Less mature for Python/Go, steeper learning curve | ❌ Rejected |
| **Monorepo with Bazel** | Google's proven solution, extreme scalability | Very steep learning curve, complex configuration | ❌ Rejected |
| **Monorepo with Turborepo** | Fast, easy to adopt, great remote caching, excellent DX, Vercel ecosystem | Newer than Bazel, less mature Python/Go support | ✅ **Accepted** |

---

## Why Turborepo

### 1. Atomic Changes Across Components

When we modify an API endpoint, we can simultaneously update:
- The server implementation
- All SDKs (Python, TS, React, Swift, Kotlin, Flutter)
- Documentation
- OpenAPI specs

This prevents version drift and ensures consistency.

```bash
# Single PR changes API + SDK + docs
git checkout -b feature/new-streaming-endpoint
# Edit apps/api/src/routes/streaming.py
# Edit packages/sdks/python/src/streaming.py
# Edit packages/sdks/typescript/src/streaming.ts
# Edit apps/docs/api-reference/streaming.md
```

### 2. Shared Build Cache

Turborepo's remote caching means:
- CI builds are faster (cache hits for unchanged packages)
- Local development is faster (share cache with team)
- Reduced compute costs

### 3. Unified CI/CD Pipeline

```yaml
# .github/workflows/ci.yml
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: ./.github/actions/setup
      - run: turbo run build test lint --filter=[origin/main...HEAD]
```

Turborepo automatically determines which packages changed and only runs tasks on affected packages.

### 4. Industry Validation

ElevenLabs (our primary competitor) uses a monorepo pattern for SDK generation, ensuring their API and SDKs stay in sync. This validates the approach for Voice AI platforms.

### 5. Task Orchestration

```json
// turbo.json
{
  "pipeline": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": ["dist/**", ".next/**"]
    },
    "test": {
      "dependsOn": ["build"]
    },
    "lint": {},
    "generate-sdk": {
      "dependsOn": ["^build"],
      "inputs": ["openapi.json"],
      "outputs": ["src/generated/**"]
    }
  }
}
```

---

## Consequences

### Positive Consequences ✅

| Aspect | Benefit |
|--------|---------|
| **Atomic Deploys** | API, SDK, and documentation changes ship together, preventing version mismatches |
| **Code Sharing** | Shared types, utilities, and proto definitions without package publishing overhead |
| **Single CI/CD** | One pipeline to maintain, consistent quality gates across all code |
| **Refactoring Safety** | Rename a field in the API and update all SDKs in a single PR |
| **Developer Onboarding** | One clone, one install, full codebase visibility |
| **Cross-Package Search** | Find all usages of a function across the entire codebase |
| **Dependency Management** | Single lockfile, consistent versioning |
| **Code Review** | Reviewers see full context of changes across components |

### Negative Consequences ⚠️

| Aspect | Challenge | Mitigation |
|--------|-----------|------------|
| **Learning Curve** | Team must learn Turborepo concepts | Documentation, training sessions, pair programming |
| **Build Slowness at Scale** | As codebase grows, builds may slow down | Remote caching, incremental builds, eventual code splitting |
| **Repository Size** | Large git history over time | Git LFS for binaries, shallow clones for CI |
| **Blast Radius** | Changes can affect multiple components | Comprehensive testing, CODEOWNERS, staged rollouts |
| **Access Control** | Harder to restrict access to specific parts | CODEOWNERS, branch protection rules, monorepo permissions |

### Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| Build times become unacceptable | Medium | High | Implement aggressive caching, consider code splitting at 50+ engineers |
| Team resistance to new tooling | Medium | Medium | Training, documentation, gradual migration |
| Merge conflicts increase | Low | Medium | Feature flags, trunk-based development |
| CI costs increase | Low | Medium | Remote caching, selective testing |

---

## ML Models: Separate Repository

We explicitly decided to keep ML model training and experimentation in a **separate repository** (`sawt-ai-models`) because:

1. **Different Lifecycle**: Models train on different schedules than platform code
2. **GPU-Heavy CI**: Training jobs require GPU runners, different from platform CI
3. **Large Artifacts**: Model checkpoints are gigabytes, unsuitable for main repo
4. **Research Freedom**: Data scientists can experiment without affecting platform stability
5. **Access Patterns**: Different teams (research vs. engineering) with different access needs

### Integration Point

The main monorepo references trained models via:
- Model registry (MLflow/Weights & Biases)
- Versioned model artifacts in S3
- Container images with baked-in models for serving

---

## CODEOWNERS Strategy

```
# .github/CODEOWNERS
*                               @sawt-ai/platform-team
/apps/api/                      @sawt-ai/backend-team
/apps/console/                  @sawt-ai/frontend-team
/packages/sdks/python/          @sawt-ai/sdk-team @sawt-ai/python-team
/packages/sdks/typescript/      @sawt-ai/sdk-team @sawt-ai/ts-team
/packages/sdks/react/           @sawt-ai/sdk-team @sawt-ai/frontend-team
/packages/sdks/swift/           @sawt-ai/sdk-team @sawt-ai/mobile-team
/packages/sdks/kotlin/          @sawt-ai/sdk-team @sawt-ai/mobile-team
/packages/sdks/flutter/         @sawt-ai/sdk-team @sawt-ai/mobile-team
/infra/                         @sawt-ai/devops-team
/packages/shared/proto/         @sawt-ai/backend-team @sawt-ai/sdk-team
```

---

## Related Documents

- [HLD-001: System Architecture Overview](../02-hld/hld-001-system-architecture.md)
- [HLD-002: Repository Structure](../02-hld/hld-002-repository-structure.md)
- [ADR-002: API Gateway Selection](./ADR-002-api-gateway-selection.md)
- [Turborepo Documentation](https://turbo.build/repo/docs)

---

## Decision Log

| Date | Event |
|------|-------|
| 2026-03-11 | Initial decision to adopt Turborepo monorepo |
| 2026-03-11 | Decision to keep ML models in separate repository |

---

## Notes

This decision should be revisited when the engineering team grows beyond 50 engineers or if build times exceed 15 minutes despite caching optimizations.
