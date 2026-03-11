---
sidebar_position: 6
title: "ADR-006: SDK Generation Strategy"
---

# ADR-006: SDK Generation Strategy

## Status

**Accepted** | Proposed: 2024-01-20 | Accepted: 2024-01-27

## Context

Sawt AI requires Software Development Kits (SDKs) to enable developers to integrate our Arabic Voice AI platform across multiple programming languages and frameworks. The success of our API depends heavily on the quality and consistency of these SDKs.

### Requirements

| Requirement | Priority | Description |
|-------------|----------|-------------|
| Language Coverage | Must Have | Python, TypeScript, React, Swift, Kotlin, Flutter |
| API Consistency | Must Have | SDKs must match OpenAPI spec exactly |
| Streaming Support | Must Have | WebSocket and gRPC streaming in all SDKs |
| Documentation | Must Have | Auto-generated docs alongside SDKs |
| Maintenance | Must Have | Sustainable with 1 SDK/DX engineer |
| Idiomatic Code | Should Have | Follow language-specific conventions |
| CI/CD Integration | Should Have | Auto-publish on API spec changes |

### Team Constraints

- **SDK/DX Team Size**: 1 engineer
- **Target Languages**: 6+ (with potential for more)
- **API Evolution**: Rapid iteration expected during growth phase
- **Quality Bar**: Must match or exceed ElevenLabs SDK quality

### Industry Benchmark

ElevenLabs, a leading Voice AI platform, uses Fern for SDK generation. Their Python SDK explicitly states: *"This SDK is generated programmatically using Fern"*. This validates the approach of automated SDK generation for audio AI platforms.

## Decision

We will use **FERN** as our SDK generation platform to automatically generate idiomatic SDKs from our OpenAPI specification.

### SDK Generation Pipeline

```mermaid
flowchart LR
    subgraph Source["Source of Truth"]
        API[API Implementation<br/>FastAPI/Go]
        SPEC[OpenAPI Spec<br/>openapi.yaml]
    end

    subgraph Generation["Fern Generation"]
        FERN[Fern CLI]
        CONFIG[Fern Config<br/>generators.yml]
        TEMPLATES[Custom Templates<br/>Optional]
    end

    subgraph Output["Generated SDKs"]
        PY[Python SDK<br/>PyPI]
        TS[TypeScript SDK<br/>npm]
        GO[Go SDK<br/>GitHub]
        JAVA[Java SDK<br/>Maven]
        RUBY[Ruby SDK<br/>RubyGems]
        CSHARP[C# SDK<br/>NuGet]
    end

    subgraph Docs["Documentation"]
        REF[API Reference]
        GUIDES[Integration Guides]
    end

    API -->|Auto-generate| SPEC
    SPEC --> FERN
    CONFIG --> FERN
    TEMPLATES --> FERN

    FERN --> PY
    FERN --> TS
    FERN --> GO
    FERN --> JAVA
    FERN --> RUBY
    FERN --> CSHARP

    FERN --> REF
    FERN --> GUIDES
```

### CI/CD Integration

```mermaid
flowchart TB
    subgraph PR["Pull Request"]
        CHANGE[API Change]
        REVIEW[Code Review]
    end

    subgraph CI["CI Pipeline"]
        LINT[Fern Lint]
        GEN[Test Generate]
        TEST[SDK Tests]
    end

    subgraph CD["CD Pipeline"]
        VERSION[Version Bump]
        PUBLISH[Publish to Registries]
        TAG[Git Tag]
    end

    CHANGE --> REVIEW
    REVIEW --> LINT
    LINT --> GEN
    GEN --> TEST
    TEST --> VERSION
    VERSION --> PUBLISH
    PUBLISH --> TAG
```

### Fern Configuration

**Directory Structure:**
```
fern/
├── definition/
│   ├── api.yml              # API metadata
│   ├── common.yml           # Shared types
│   ├── streaming.yml        # WebSocket/gRPC streaming
│   ├── tts.yml              # Text-to-Speech endpoints
│   ├── stt.yml              # Speech-to-Text endpoints
│   ├── voices.yml           # Voice management
│   └── agents.yml           # Conversational agents
├── generators.yml           # SDK generator config
└── custom/
    └── templates/           # Optional custom templates
```

**Sample generators.yml:**
```yaml
default-group: publish

groups:
  local:
    generators:
      - name: fernapi/fern-python-sdk
        version: 0.8.0
        output:
          location: local-file-system
          path: ../generated/python
      - name: fernapi/fern-typescript-sdk
        version: 0.9.0
        output:
          location: local-file-system
          path: ../generated/typescript

  publish:
    generators:
      - name: fernapi/fern-python-sdk
        version: 0.8.0
        output:
          location: pypi
          package-name: sawt-ai
          token: ${PYPI_TOKEN}
        config:
          client_class_name: SawtAI
          package_name: sawt_ai
        github:
          repository: sawt-ai/sawt-python

      - name: fernapi/fern-typescript-sdk
        version: 0.9.0
        output:
          location: npm
          package-name: @sawt-ai/sdk
          token: ${NPM_TOKEN}
        config:
          namespaceExport: SawtAI
        github:
          repository: sawt-ai/sawt-typescript

      - name: fernapi/fern-java-sdk
        version: 0.8.0
        output:
          location: maven
          coordinate: ai.sawt:sawt-java-sdk
          username: ${MAVEN_USERNAME}
          password: ${MAVEN_PASSWORD}
        github:
          repository: sawt-ai/sawt-java

      - name: fernapi/fern-go-sdk
        version: 0.9.0
        output:
          location: github
          repo: sawt-ai/sawt-go
          mode: pull-request
```

## Why Fern

### Comparison with Alternatives

| Criteria | Fern | OpenAPI Generator | Stainless | Speakeasy | Manual |
|----------|------|-------------------|-----------|-----------|--------|
| **Code Quality** | Excellent | Good | Excellent | Good | Excellent* |
| **Language Coverage** | 6+ | 10+ | 5+ | 8+ | Unlimited |
| **Streaming Support** | Native | Partial | Native | Native | Full control |
| **Documentation Gen** | Yes | Basic | Yes | Yes | Manual |
| **Customization** | Moderate | High | Low | Moderate | Full |
| **Maintenance Overhead** | Low | Medium | Low | Low | High |
| **Maturity** | High | Very High | Medium | Medium | N/A |
| **Cost** | $$$ | Free | $$$ | $$$ | High (labor) |
| **ElevenLabs Usage** | Yes | No | No | No | N/A |

*Manual development produces excellent quality but is unsustainable

### Detailed Rationale

#### Why Fern over OpenAPI Generator

| Aspect | OpenAPI Generator | Fern |
|--------|-------------------|------|
| Output Quality | Requires heavy customization | Production-ready out of box |
| Streaming | Limited support | First-class WebSocket/gRPC |
| Documentation | Basic | Beautiful, interactive docs |
| Developer Experience | Complex configuration | Simple, intuitive CLI |
| Support | Community | Dedicated support team |
| Updates | Manual version management | Automated via GitHub integration |

**Key Differentiator**: Fern generates idiomatic code that feels hand-written. OpenAPI Generator produces code that often requires post-processing to meet quality standards.

#### Why Fern over Manual Development

**Resource Reality Check:**

| Approach | Engineer Hours/Month | Annual Cost | Quality Consistency |
|----------|---------------------|-------------|---------------------|
| Manual (6 languages) | ~240 hours | $300K+ | Variable |
| Fern + 1 Engineer | ~40 hours | $50K | High |
| **Savings** | **~200 hours** | **$250K** | **Improved** |

With only 1 SDK/DX engineer, manual development across 6+ languages is operationally impossible while maintaining quality and velocity.

#### Why Fern over Stainless

| Criteria | Stainless | Fern |
|----------|-----------|------|
| Maturity | Newer (2022) | Established (2021) |
| Language Targets | 5 | 6+ |
| Audio AI Experience | Limited | Proven (ElevenLabs) |
| Customization | Very limited | Moderate |
| Pricing | Similar | Similar |

**Key Differentiator**: Fern has proven success in the Voice AI domain with ElevenLabs as a reference customer.

#### Why Fern over Speakeasy

| Criteria | Speakeasy | Fern |
|----------|-----------|------|
| Focus | API portals + SDKs | SDK-first |
| Audio Streaming | Supported | Optimized |
| Documentation | Good | Excellent |
| Terraform Provider | Yes | No |

**Key Differentiator**: Fern's SDK-first approach aligns better with our developer experience priorities.

## Consequences

### Positive Consequences

1. **Consistency Across Languages**
   - All SDKs share identical API surface and behavior
   - Naming conventions are consistent (e.g., `createVoice()` in all SDKs)
   - Error handling patterns are uniform

2. **Maintenance Reduction**
   - Single source of truth: OpenAPI spec
   - One engineer can maintain 6+ language SDKs
   - API changes propagate automatically to all SDKs

3. **Rapid Iteration**
   - New API endpoints available in SDKs within hours
   - Bug fixes in spec fix all SDKs simultaneously
   - Can experiment with new languages easily

4. **High-Quality Output**
   - Idiomatic code in each language
   - Proper type safety (TypeScript types, Python type hints)
   - Built-in retry logic, pagination, and error handling

5. **Documentation Integration**
   - Auto-generated API reference
   - Code snippets in all languages
   - Interactive request builder

6. **Developer Experience**
   - Quick start guides for each language
   - Consistent authentication patterns
   - Streaming abstractions that feel native

### Negative Consequences

1. **Vendor Dependency**
   - Locked into Fern's ecosystem and pricing
   - If Fern shuts down or changes pricing, migration required
   - Limited ability to switch generators mid-flight

2. **Limited Customization**
   - Cannot heavily customize generated code style
   - Must work within Fern's generator constraints
   - Some language-specific optimizations may not be possible

3. **Generated Code Style**
   - May not match all preferences
   - Some developers distrust generated code
   - Stack traces reference generated code

4. **Learning Curve**
   - Team must learn Fern's configuration format
   - Understanding generator limitations takes time
   - Debugging generation issues requires expertise

5. **Streaming Complexity**
   - WebSocket streaming requires careful OpenAPI spec design
   - gRPC streaming support varies by language generator
   - May need custom templates for advanced streaming patterns

### Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| Fern business continuity | Low | High | Maintain OpenAPI spec; can migrate to alternative |
| Generated code quality issues | Medium | Medium | Extensive testing; custom templates for critical paths |
| Language generator limitations | Medium | Medium | Evaluate before committing; contribute to Fern open source |
| Spec drift from implementation | Medium | High | Automated spec generation from code; CI validation |
| Developer adoption resistance | Low | Medium | Education; showcase quality; community engagement |

## Implementation Plan

### Phase 1: Foundation (Weeks 1-2)
- [ ] Set up Fern configuration repository
- [ ] Define OpenAPI spec structure
- [ ] Configure Python and TypeScript generators
- [ ] Set up CI/CD pipeline for SDK generation

### Phase 2: Core SDKs (Weeks 3-6)
- [ ] Generate and publish Python SDK
- [ ] Generate and publish TypeScript SDK
- [ ] Write integration tests for both SDKs
- [ ] Create documentation and examples

### Phase 3: Expansion (Weeks 7-10)
- [ ] Generate and publish React SDK
- [ ] Generate and publish Swift SDK
- [ ] Generate and publish Kotlin SDK
- [ ] Generate and publish Flutter SDK

### Phase 4: Optimization (Weeks 11-12)
- [ ] Add streaming support across all SDKs
- [ ] Implement custom templates for Arabic audio handling
- [ ] Performance optimization
- [ ] Developer feedback integration

## Registry Targets

| Language | Registry | Package Name |
|----------|----------|--------------|
| Python | PyPI | `sawt-ai` |
| TypeScript | npm | `@sawt-ai/sdk` |
| React | npm | `@sawt-ai/react` |
| Swift | SPM | `sawt-ai` |
| Kotlin | Maven Central | `ai.sawt:sawt-android` |
| Flutter | pub.dev | `sawt_ai` |
| Go | GitHub | `github.com/sawt-ai/sawt-go` |
| Java | Maven Central | `ai.sawt:sawt-java-sdk` |

## Success Metrics

| Metric | Target | Measurement |
|--------|--------|-------------|
| Time to new SDK release | < 2 hours | From API spec merge to registry publish |
| SDK download count | 10K/month | Across all registries |
| Developer satisfaction | > 4.0/5.0 | Quarterly survey |
| SDK issue resolution time | < 48 hours | GitHub issue tracking |
| API spec → SDK sync | 100% | Automated validation |

## Related Decisions

- ADR-003: API Gateway Architecture
- ADR-005: Streaming Architecture
- ADR-010: Developer Experience Strategy

## References

- [Fern Documentation](https://docs.buildwithfern.com/)
- [ElevenLabs Python SDK](https://github.com/elevenlabs/elevenlabs-python) - Fern-generated reference
- [OpenAPI Specification](https://spec.openapis.org/)
- [Fern vs. OpenAPI Generator Comparison](https://www.buildwithfern.com/blog/fern-vs-openapi-generator)
