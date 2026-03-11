---
sidebar_position: 9
title: "ADR-009: Identity & Auth"
---

# ADR-009: Identity and Authentication Provider

## Status

**Accepted**

Date: 2026-03-11

## Context

Sawt AI requires a comprehensive identity and authentication solution that serves two distinct customer segments:

1. **Self-Serve Developers**: Individual developers and small teams who sign up directly through our platform. They need:
   - User registration and login
   - Multi-factor authentication (MFA)
   - Social login (Google, GitHub)
   - Password reset and account recovery
   - API key management for programmatic access

2. **Enterprise Customers**: Large organizations requiring enterprise-grade authentication. They need:
   - Single Sign-On (SSO) via SAML 2.0
   - Integration with major Identity Providers (Azure AD, Okta, Google Workspace, OneLogin)
   - Directory synchronization for automatic user provisioning/deprovisioning
   - Domain verification and organization claim
   - Role mapping from IdP to Sawt AI roles
   - Admin portal for self-service SSO configuration

Our platform is multi-tenant SaaS running on AWS EKS, targeting Series A funding with a small engineering team (10-14 engineers). We need a solution that:
- Accelerates time-to-market for authentication features
- Minimizes operational overhead
- Scales with our enterprise growth
- Provides excellent developer experience
- Supports both self-serve and enterprise sales motions

### Authentication Requirements Matrix

| Feature | Self-Serve | Enterprise | Priority |
|---------|-----------|------------|----------|
| Email/Password Login | Required | Required | P0 |
| Social Login (Google, GitHub) | Required | Nice-to-have | P1 |
| MFA (TOTP, SMS) | Required | Required | P0 |
| SSO/SAML | Not needed | Required | P0 |
| Directory Sync (SCIM) | Not needed | Required | P1 |
| Domain Verification | Not needed | Required | P0 |
| Admin Portal | Basic | Advanced | P1 |
| API Key Management | Required | Required | P0 |
| Session Management | Required | Required | P0 |
| Audit Logs | Basic | Detailed | P1 |

## Decision

**We will use WorkOS as our identity provider for SSO, SAML, and directory sync, combined with a custom-built API key management system.**

### Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           Sawt AI Platform                                  │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  ┌─────────────────────┐         ┌─────────────────────────────────────┐   │
│  │   Web Application   │         │        API Gateway (Kong/AWS)       │   │
│  │    (Next.js App)    │         │                                     │   │
│  └──────────┬──────────┘         └───────────────┬─────────────────────┘   │
│             │                                    │                         │
│             │ OAuth 2.0 / SAML                   │ API Key (Header)        │
│             ▼                                    ▼                         │
│  ┌─────────────────────┐         ┌─────────────────────────────────────┐   │
│  │      WorkOS         │         │      Custom API Key Service         │   │
│  │  (Identity Provider)│         │      (Go/Node.js Microservice)      │   │
│  │                     │         │                                     │   │
│  │  • User Directory   │         │  • Key Generation & Rotation        │   │
│  │  • SSO/SAML         │         │  • Permission Scopes                │   │
│  │  • MFA              │         │  • Rate Limiting Rules              │   │
│  │  • Social Login     │         │  • Usage Tracking                   │   │
│  │  • Directory Sync   │         │  • Redis Cache Layer                │   │
│  └──────────┬──────────┘         └───────────────┬─────────────────────┘   │
│             │                                    │                         │
│             │ Webhook                            │ PostgreSQL              │
│             ▼                                    ▼                         │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │                    Control Plane Monolith                           │   │
│  │  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────────┐   │   │
│  │  │  Auth   │ │ Billing │ │Workspace│ │ Webhook │ │ Feature Flag│   │   │
│  │  │ Module  │ │ Module  │ │ Module  │ │ Module  │ │   Module    │   │   │
│  │  └─────────┘ └─────────┘ └─────────┘ └─────────┘ └─────────────┘   │   │
│  │                                                                     │   │
│  │              Shared PostgreSQL Database (User Data)                 │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Token Strategy

| Token Type | Lifetime | Storage | Use Case |
|------------|----------|---------|----------|
| Access Token (JWT) | 15 minutes | Memory (httpOnly cookie) | Web session authentication |
| Refresh Token | 7 days | httpOnly cookie + Database | Token renewal |
| API Key | Long-lived (configurable) | Secure header | Programmatic API access |

### API Key Management (Custom Built)

API keys are managed separately from WorkOS because:
- WorkOS focuses on user identity, not programmatic API access
- API keys need custom permission scoping per workspace
- Rate limiting and usage tracking require tight integration with our billing system

**Implementation Details:**

```
API Key Format: sawt_live_<prefix>_<random>
                 sawt_test_<prefix>_<random>

Example: sawt_live_abc123def456_xxxxxxxxxxxxxxxx

Storage:
  - PostgreSQL: Key metadata (id, workspace_id, scopes, created_at, expires_at)
  - Redis: Hot cache for key lookups (TTL: 5 minutes)
  - Hashed secret: bcrypt with salt (never store plaintext)

Lookup Flow:
  1. Extract key from Authorization header
  2. Check Redis cache (O(1) lookup)
  3. Cache miss → Query PostgreSQL
  4. Validate hash → Return workspace context
  5. Update Redis for subsequent requests
```

### WorkOS Integration Points

| Integration | Purpose | Implementation |
|-------------|---------|----------------|
| User Authentication | Login/signup flows | WorkOS AuthKit (hosted UI) |
| SSO/SAML | Enterprise login | WorkOS SSO with 100+ IdP configs |
| Directory Sync | Auto-provisioning | WorkOS Directory Sync (SCIM) |
| Admin Portal | Self-service SSO config | WorkOS Admin Portal (embedded) |
| Webhooks | Real-time sync | WorkOS webhooks → Control Plane |

## Consequences

### Positive Consequences

1. **Rapid Enterprise Feature Delivery**
   - SSO/SAML implementation in days, not months
   - Pre-built IdP integrations (Azure AD, Okta, Google Workspace, etc.)
   - Directory sync out of the box
   - Admin portal for customer self-service reduces support burden

2. **Enterprise Sales Enablement**
   - Check-the-box compliance for enterprise security requirements
   - Domain verification prevents unauthorized access
   - Audit trails for compliance (SOC 2, ISO 27001)
   - Competitive against Auth0/Clerk for B2B use cases

3. **Operational Simplicity**
   - Fully managed service (no infrastructure to operate)
   - Automatic security updates and patches
   - High availability SLA (99.99%)
   - No dedicated identity engineering team required

4. **Developer Experience**
   - Clean SDKs (Node.js, Python, Go)
   - Excellent documentation
   - Local development support
   - Webhook testing tools

5. **Startup-Friendly Pricing**
   - Free tier for development
   - Per-SSO connection pricing (predictable at scale)
   - No per-user fees for basic auth

### Negative Consequences

1. **Vendor Dependency**
   - Migration away from WorkOS would require significant effort
   - SSO configurations are WorkOS-specific
   - Custom integrations with WorkOS webhooks
   - **Mitigation**: Abstract WorkOS behind internal auth interfaces

2. **Cost Scaling**
   - Each enterprise SSO connection has incremental cost
   - At 100+ enterprise customers, costs become significant
   - Directory sync is premium feature
   - **Mitigation**: Pass through SSO costs to enterprise pricing tier

3. **Limited Customization**
   - Login UI customization has constraints
   - Cannot fully white-label authentication flows
   - Limited control over MFA enrollment flows
   - **Mitigation**: Use WorkOS AuthKit for standard flows, custom UI for advanced cases

4. **Feature Gaps**
   - No built-in API key management (hence custom solution)
   - Limited session management customization
   - No built-in bot detection/rate limiting
   - **Mitigation**: Implement complementary services for missing features

### Comparison with Alternatives

| Criteria | WorkOS | Auth0 | Clerk | Custom Build |
|----------|--------|-------|-------|--------------|
| **B2B/SSO Focus** | Excellent | Good | Fair | N/A |
| **SAML Support** | Native, 100+ IdPs | Native | Limited | Complex |
| **Directory Sync** | Built-in | Enterprise add-on | Not available | Complex |
| **Admin Portal** | Included | Add-on | Not available | Build yourself |
| **Pricing (Startup)** | $0-500/mo | $500-2000/mo | $0-100/mo | Dev time |
| **Implementation Time** | 1-2 weeks | 2-4 weeks | 1 week | 2-3 months |
| **Operational Overhead** | None | Low | None | High |
| **Customization** | Medium | High | High | Unlimited |
| **Maturity** | Growing | Very High | Growing | N/A |

### Why Not Alternatives

**Auth0 (Okta)**
- More expensive at our stage ($500+/month minimum for enterprise features)
- More complex configuration model
- Overkill for current needs (we don't need B2C social login complexity)
- Stronger B2C focus, B2B features feel bolted-on

**Clerk**
- Excellent developer experience for B2C
- Weaker enterprise SSO capabilities
- No directory sync support
- Better suited for consumer apps than B2B SaaS

**Supabase Auth / Firebase Auth**
- Good for simple authentication
- No enterprise SSO/SAML support
- Would need to build enterprise features ourselves
- Ties us to specific backend ecosystem

**Custom Build (Passport.js + SAML libraries)**
- SSO/SAML protocol implementation is complex and error-prone
- Security vulnerabilities likely without dedicated expertise
- Ongoing maintenance burden
- Diverts engineering resources from core AI features
- **Verdict**: Not viable given team size and priorities

## Related Decisions

- [ADR-010: Service Granularity](./ADR-010-service-granularity.md) - Control plane monolith contains auth module
- [ADR-011: Event-Driven Architecture](./ADR-011-event-driven-architecture.md) - Webhook events from WorkOS
- [ADR-012: Workflow Orchestration](./ADR-012-workflow-orchestration.md) - User provisioning workflows

## References

- [WorkOS Documentation](https://workos.com/docs)
- [WorkOS Pricing](https://workos.com/pricing)
- [SAML 2.0 Specification](http://docs.oasis-open.org/security/saml/Post2.0/sstc-saml-tech-overview-2.0.html)
- [SCIM Protocol](https://datatracker.ietf.org/doc/html/rfc7643)
- [CloudEvents Specification](https://cloudevents.io/)

## Notes

- Revisit this decision at 100+ enterprise customers or if SSO costs exceed 5% of revenue
- Consider building abstraction layer to reduce vendor lock-in
- Monitor WorkOS feature roadmap for API key management capabilities
