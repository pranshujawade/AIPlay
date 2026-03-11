---
sidebar_position: 1
title: "Control Plane"
---

# Control Plane Low-Level Design (LLD)

## Document Information

| Field | Value |
|-------|-------|
| **Status** | Draft |
| **Date** | 2026-03-11 |
| **Author** | Platform Architecture Team |
| **Related ADRs** | ADR-002, ADR-007, ADR-009, ADR-010 |

---

## Table of Contents

1. [Overview](#1-overview)
2. [Module Architecture](#2-module-architecture)
3. [API Gateway (Kong) Configuration](#3-api-gateway-kong-configuration)
4. [Authentication Flow](#4-authentication-flow)
5. [Rate Limiting Design](#5-rate-limiting-design)
6. [API Key Management](#6-api-key-management)
7. [Workspace Management](#7-workspace-management)
8. [Webhook Delivery System](#8-webhook-delivery-system)
9. [Feature Flag Integration](#9-feature-flag-integration)
10. [Database Schema](#10-database-schema)
11. [Error Handling](#11-error-handling)
12. [Health Checks](#12-health-checks)

---

## 1. Overview

### 1.1 Purpose

This document provides the Low-Level Design (LLD) for the Sawt AI Control Plane, a **Modular Monolith** (per ADR-010) implemented in Go. The Control Plane provides centralized business logic services including authentication, billing, workspace management, API key management, webhooks, and feature flags.

### 1.2 Architecture Context

```mermaid
flowchart TB
    subgraph External["External Layer"]
        CDN[CloudFront CDN]
        NLB[AWS NLB]
    end

    subgraph Gateway["API Gateway Layer"]
        KONG[Kong Gateway Cluster]
    end

    subgraph ControlPlane["Control Plane Monolith"]
        subgraph Modules["Internal Modules"]
            AUTH[Auth Module]
            BILL[Billing Module]
            WS[Workspace Module]
            KEY[API Key Module]
            WH[Webhook Module]
            FF[Feature Flag Module]
            CFG[Config Module]
        end
    end

    subgraph Data["Data Layer"]
        PG[(PostgreSQL)]
        REDIS[(Redis)]
        DDB[(DynamoDB<br/>Metering)]
    end

    subgraph ExternalSvcs["External Services"]
        WORKOS[WorkOS]
        STRIPE[Stripe]
        LD[LaunchDarkly]
    end

    CDN --> NLB
    NLB --> KONG
    KONG --> AUTH
    KONG --> BILL
    KONG --> WS
    KONG --> KEY
    KONG --> WH

    AUTH <--> WORKOS
    BILL <--> STRIPE
    FF <--> LD

    Modules <--> PG
    Modules <--> REDIS
    BILL <--> DDB
```

### 1.3 Technology Stack

| Component | Technology | Version |
|-----------|------------|---------|
| Runtime | Go | 1.22+ |
| Web Framework | Gin / Echo | Latest |
| ORM | GORM | v2 |
| Database | PostgreSQL | 15+ |
| Cache | Redis | 7+ |
| API Gateway | Kong | 3.x |
| Identity | WorkOS | Latest |
| Payments | Stripe | Latest |
| Feature Flags | LaunchDarkly | Latest |

---

## 2. Module Architecture

### 2.1 Component Diagram

```mermaid
flowchart TB
    subgraph Monolith["Control Plane Monolith (Single Deployable)"]
        direction TB

        subgraph SharedInfra["Shared Infrastructure"]
            DB[(PostgreSQL)]
            CACHE[(Redis)]
            BUS[Event Bus<br/>In-Process]
        end

        subgraph ModulesLayer["Business Modules"]
            direction LR

            subgraph AuthMod["Auth Module"]
                AUTH_HANDLER[HTTP Handlers]
                AUTH_SERVICE[Auth Service]
                AUTH_REPO[Repository]
                AUTH_DOMAIN[Domain Models]
            end

            subgraph BillMod["Billing Module"]
                BILL_HANDLER[HTTP Handlers]
                BILL_SERVICE[Billing Service]
                BILL_REPO[Repository]
                STRIPE_CLIENT[Stripe Client]
            end

            subgraph WSMod["Workspace Module"]
                WS_HANDLER[HTTP Handlers]
                WS_SERVICE[Workspace Service]
                WS_REPO[Repository]
                RBAC[RBAC Engine]
            end

            subgraph KeyMod["API Key Module"]
                KEY_HANDLER[HTTP Handlers]
                KEY_SERVICE[Key Service]
                KEY_REPO[Repository]
                KEY_CACHE[Redis Cache]
            end

            subgraph WHMod["Webhook Module"]
                WH_HANDLER[HTTP Handlers]
                WH_SERVICE[Webhook Service]
                WH_REPO[Repository]
                WH_WORKER[Delivery Worker]
            end

            subgraph FFMod["Feature Flag Module"]
                FF_HANDLER[HTTP Handlers]
                FF_SERVICE[Flag Service]
                FF_CLIENT[LaunchDarkly Client]
            end

            subgraph ConfigMod["Config Module"]
                CFG_HANDLER[HTTP Handlers]
                CFG_SERVICE[Config Service]
                CFG_REPO[Repository]
            end
        end
    end

    subgraph External["External Services"]
        WORKOS[WorkOS]
        STRIPE[Stripe API]
        LD[LaunchDarkly]
    end

    %% Internal Connections
    AUTH_HANDLER --> AUTH_SERVICE
    AUTH_SERVICE --> AUTH_REPO
    AUTH_SERVICE --> AUTH_DOMAIN
    AUTH_SERVICE --> BUS

    BILL_HANDLER --> BILL_SERVICE
    BILL_SERVICE --> BILL_REPO
    BILL_SERVICE --> STRIPE_CLIENT
    BILL_SERVICE --> BUS

    WS_HANDLER --> WS_SERVICE
    WS_SERVICE --> WS_REPO
    WS_SERVICE --> RBAC
    WS_SERVICE --> BUS

    KEY_HANDLER --> KEY_SERVICE
    KEY_SERVICE --> KEY_REPO
    KEY_SERVICE --> KEY_CACHE
    KEY_SERVICE --> BUS

    WH_HANDLER --> WH_SERVICE
    WH_SERVICE --> WH_REPO
    WH_SERVICE --> WH_WORKER
    WH_SERVICE --> BUS

    FF_HANDLER --> FF_SERVICE
    FF_SERVICE --> FF_CLIENT

    CFG_HANDLER --> CFG_SERVICE
    CFG_SERVICE --> CFG_REPO

    %% Data Layer Connections
    AUTH_REPO --> DB
    BILL_REPO --> DB
    WS_REPO --> DB
    KEY_REPO --> DB
    WH_REPO --> DB
    CFG_REPO --> DB

    KEY_CACHE --> CACHE

    %% External Connections
    AUTH_SERVICE --> WORKOS
    STRIPE_CLIENT --> STRIPE
    FF_CLIENT --> LD
```

### 2.2 Module Interface Contracts

Each module exposes a well-defined interface for internal communication:

```go
// Module boundaries - internal APIs

// Auth Module Interface
type AuthModule interface {
    ValidateSession(ctx context.Context, token string) (*Session, error)
    ValidateAPIKey(ctx context.Context, key string) (*APIKeyContext, error)
    GetUser(ctx context.Context, userID string) (*User, error)
    GetOrganization(ctx context.Context, orgID string) (*Organization, error)
}

// Billing Module Interface
type BillingModule interface {
    GetCreditBalance(ctx context.Context, orgID string) (int64, error)
    ConsumeCredits(ctx context.Context, orgID string, amount int64, reason string) error
    GetSubscription(ctx context.Context, orgID string) (*Subscription, error)
}

// Workspace Module Interface
type WorkspaceModule interface {
    GetWorkspace(ctx context.Context, workspaceID string) (*Workspace, error)
    GetMemberRole(ctx context.Context, workspaceID, userID string) (Role, error)
    HasPermission(ctx context.Context, workspaceID, userID string, perm Permission) (bool, error)
}

// API Key Module Interface
type APIKeyModule interface {
    ValidateKey(ctx context.Context, key string) (*KeyValidationResult, error)
    GetKeyScopes(ctx context.Context, keyID string) ([]Scope, error)
}

// Webhook Module Interface
type WebhookModule interface {
    RegisterEvent(ctx context.Context, event Event) error
    GetActiveEndpoints(ctx context.Context, workspaceID string) ([]WebhookEndpoint, error)
}
```

### 2.3 Directory Structure

```
control-plane/
├── cmd/
│   └── api/
│       └── main.go                    # Application entry point
├── internal/
│   ├── auth/                          # Auth Module
│   │   ├── handler/
│   │   │   ├── login.go
│   │   │   ├── logout.go
│   │   │   ├── sso.go
│   │   │   └── session.go
│   │   ├── service/
│   │   │   ├── auth_service.go
│   │   │   ├── workos_client.go
│   │   │   └── jwt_manager.go
│   │   ├── repository/
│   │   │   └── user_repository.go
│   │   └── domain/
│   │       ├── user.go
│   │       ├── session.go
│   │       └── organization.go
│   ├── billing/                       # Billing Module
│   │   ├── handler/
│   │   ├── service/
│   │   ├── repository/
│   │   └── domain/
│   ├── workspace/                     # Workspace Module
│   │   ├── handler/
│   │   ├── service/
│   │   ├── repository/
│   │   └── domain/
│   ├── apikey/                        # API Key Module
│   │   ├── handler/
│   │   ├── service/
│   │   ├── repository/
│   │   └── domain/
│   ├── webhook/                       # Webhook Module
│   │   ├── handler/
│   │   ├── service/
│   │   ├── worker/
│   │   ├── repository/
│   │   └── domain/
│   ├── featureflag/                   # Feature Flag Module
│   │   ├── handler/
│   │   └── service/
│   ├── config/                        # Config Module
│   │   ├── handler/
│   │   ├── service/
│   │   └── repository/
│   └── shared/                        # Shared Infrastructure
│       ├── database/
│       ├── middleware/
│       ├── errors/
│       ├── events/
│       └── validation/
├── pkg/                               # Public packages
│   └── client/                        # SDK clients
├── migrations/                        # Database migrations
├── config/                            # Configuration files
└── tests/                             # Integration tests
```

---

## 3. API Gateway (Kong) Configuration

### 3.1 Kong Architecture

```mermaid
flowchart TB
    subgraph Client["Client Layer"]
        WEB[Web Console]
        SDK[SDK Clients]
        API[API Clients]
    end

    subgraph Kong["Kong Gateway Cluster"]
        direction TB

        subgraph Plugins["Global Plugins"]
            CORS[CORS Plugin]
            CORRELATION[Correlation ID]
            LOGGING[File Log Plugin]
            PROM[Prometheus]
        end

        subgraph Routes["Route Definitions"]
            R_AUTH[/v1/auth/*]
            R_BILL[/v1/billing/*]
            R_WS[/v1/workspaces/*]
            R_KEYS[/v1/keys/*]
            R_WEBHOOKS[/v1/webhooks/*]
            R_WS_SOCK[/v1/stream/*]
        end

        subgraph ServicePlugins["Service-Specific Plugins"]
            RL_AUTH[Rate Limit: Auth]
            RL_API[Rate Limit: API]
            KEY_AUTH[Key Auth]
            JWT[JWT Auth]
            TRANSFORM[Request Transformer]
        end
    end

    subgraph Upstream["Upstream Services"]
        CP[Control Plane
Monolith]
        STREAM[Streaming Service]
    end

    WEB --> CORS
    SDK --> CORS
    API --> CORS

    CORS --> Routes

    R_AUTH --> RL_AUTH
    R_BILL --> RL_API
    R_WS --> RL_API
    R_KEYS --> RL_API
    R_WEBHOOKS --> RL_API
    R_WS_SOCK --> RL_API

    RL_AUTH --> JWT
    RL_API --> KEY_AUTH

    JWT --> TRANSFORM
    KEY_AUTH --> TRANSFORM

    TRANSFORM --> CP
    R_WS_SOCK --> STREAM
```

### 3.2 Declarative Configuration (kong.yml)

```yaml
_format_version: "3.0"
_transform: true

# Global Plugins
global_plugins:
  - name: cors
    config:
      origins:
        - "https://console.sawt.ai"
        - "https://*.sawt.ai"
        - "http://localhost:3000"  # Development
      methods:
        - GET
        - POST
        - PUT
        - DELETE
        - PATCH
        - OPTIONS
      headers:
        - Authorization
        - Content-Type
        - X-Request-ID
        - X-Workspace-ID
      max_age: 3600
      credentials: true

  - name: correlation-id
    config:
      header_name: X-Request-ID
      generator: uuid
      echo_downstream: true

  - name: prometheus
    config:
      per_consumer: true
      status_code_metrics: true
      latency_metrics: true
      bandwidth_metrics: true

  - name: file-log
    config:
      path: /var/log/kong/access.log
      reopen: true

# Services and Routes
services:
  # Control Plane REST API
  - name: control-plane-api
    url: http://control-plane:8080
    routes:
      - name: auth-routes
        paths:
          - /v1/auth
        strip_path: false
        methods:
          - GET
          - POST
          - OPTIONS
        plugins:
          - name: rate-limiting
            config:
              minute: 20
              hour: 100
              policy: redis
              redis_host: redis
              redis_port: 6379
              fault_tolerant: true
              hide_client_headers: false
              redis_timeout: 2000

      - name: billing-routes
        paths:
          - /v1/billing
        strip_path: false
        plugins:
          - name: rate-limiting
            config:
              minute: 60
              policy: redis
              redis_host: redis
          - name: key-auth
            config:
              key_names:
                - Authorization
              hide_credentials: true
          - name: request-transformer
            config:
              add:
                headers:
                  - X-Authenticated:true

      - name: workspace-routes
        paths:
          - /v1/workspaces
        strip_path: false
        plugins:
          - name: rate-limiting
            config:
              minute: 120
              policy: redis
              redis_host: redis
          - name: key-auth
            config:
              key_names:
                - Authorization

      - name: apikey-routes
        paths:
          - /v1/keys
        strip_path: false
        plugins:
          - name: rate-limiting
            config:
              minute: 30
              policy: redis
          - name: key-auth

      - name: webhook-routes
        paths:
          - /v1/webhooks
        strip_path: false
        plugins:
          - name: rate-limiting
            config:
              minute: 60
              policy: redis
          - name: key-auth

  # WebSocket Streaming Service
  - name: streaming-service
    url: http://streaming-service:8080
    protocol: http
    routes:
      - name: streaming-tts
        paths:
          - /v1/stream/tts
        strip_path: false
        protocols:
          - http
          - https
        plugins:
          - name: rate-limiting
            config:
              minute: 120
              policy: redis
          - name: key-auth
          - name: request-transformer
            config:
              add:
                headers:
                  - X-Connection-Type:websocket

# Consumer Groups (per tier)
consumer_groups:
  - name: free-tier
    plugins:
      - name: rate-limiting
        config:
          minute: 20
          hour: 100
          day: 500

  - name: starter-tier
    plugins:
      - name: rate-limiting
        config:
          minute: 100
          hour: 1000
          day: 10000

  - name: growth-tier
    plugins:
      - name: rate-limiting
        config:
          minute: 500
          hour: 5000
          day: 50000

  - name: pro-tier
    plugins:
      - name: rate-limiting
        config:
          minute: 2000
          hour: 20000
          day: 200000

  - name: business-tier
    plugins:
      - name: rate-limiting
        config:
          minute: 10000
          hour: 100000

  - name: enterprise-tier
    plugins:
      - name: rate-limiting
        config:
          minute: 50000
          hour: 500000
```

### 3.3 Custom Kong Plugins

#### 3.3.1 API Key Resolution Plugin

```lua
-- plugins/apikey-resolver/handler.lua
local BasePlugin = require "kong.plugins.base_plugin"
local APIKeyResolver = BasePlugin:extend()

APIKeyResolver.PRIORITY = 900
APIKeyResolver.VERSION = "1.0.0"

function APIKeyResolver:new()
  APIKeyResolver.super.new(self, "apikey-resolver")
end

function APIKeyResolver:access(conf)
  APIKeyResolver.super.access(self)

  -- Extract API key from various sources
  local api_key = kong.request.get_header("Authorization")

  if api_key then
    -- Handle "Bearer sk_..." format
    if api_key:sub(1, 7):lower() == "bearer " then
      api_key = api_key:sub(8)
    end

    -- Validate key format
    if not api_key:match("^sk_[a-z]+_[a-zA-Z0-9]+") then
      return kong.response.exit(401, {
        error = {
          code = "INVALID_API_KEY_FORMAT",
          message = "API key format is invalid"
        }
      })
    end

    -- Set upstream headers
    kong.service.request.set_header("X-API-Key", api_key)
  end
end

return APIKeyResolver
```

#### 3.3.2 Workspace Context Plugin

```lua
-- plugins/workspace-context/handler.lua
local http = require "resty.http"
local cjson = require "cjson"

local WorkspaceContext = {
  PRIORITY = 800,
  VERSION = "1.0.0"
}

function WorkspaceContext:access(conf)
  local api_key = kong.request.get_header("X-API-Key")

  if not api_key then
    return
  end

  -- Call control plane to resolve key to workspace
  local httpc = http.new()
  local res, err = httpc:request_uri(conf.control_plane_url .. "/internal/resolve-key", {
    method = "POST",
    headers = {
      ["Content-Type"] = "application/json",
      ["X-Internal-Token"] = conf.internal_token
    },
    body = cjson.encode({ api_key = api_key }),
    ssl_verify = conf.ssl_verify
  })

  if not res or res.status ~= 200 then
    kong.log.err("Failed to resolve API key: ", err or "unknown error")
    return kong.response.exit(401, {
      error = {
        code = "INVALID_API_KEY",
        message = "The provided API key is invalid or revoked"
      }
    })
  end

  local ctx = cjson.decode(res.body)

  -- Set workspace context headers
  kong.service.request.set_header("X-Workspace-ID", ctx.workspace_id)
  kong.service.request.set_header("X-Organization-ID", ctx.organization_id)
  kong.service.request.set_header("X-Plan-Tier", ctx.plan_tier)
  kong.service.request.set_header("X-Rate-Limit-Tier", ctx.rate_limit_tier)
end

return WorkspaceContext
```

---

## 4. Authentication Flow

### 4.1 Login Flow (WorkOS AuthKit)

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant FE as Web App
    participant CP as Control Plane
    participant WO as WorkOS
    participant DB as PostgreSQL
    participant RD as Redis

    U->>FE: Click "Sign In"
    FE->>CP: GET /v1/auth/login
    CP->>WO: Get Authorization URL
    WO-->>CP: auth.sawt.ai/authorize?...
    CP-->>FE: Redirect to WorkOS

    FE->>WO: Authenticate (email/password/SSO)
    WO->>WO: Validate credentials
    WO-->>FE: Redirect with authorization code

    FE->>CP: POST /v1/auth/callback<br/>{code}
    CP->>WO: Exchange code for tokens
    WO-->>CP: {access_token, refresh_token, user_info}

    CP->>DB: Get or Create User
    DB-->>CP: User record

    CP->>DB: Get Organization membership
    DB-->>CP: Organizations

    CP->>RD: Store session<br/>SET session:{id} {data} EX 3600
    RD-->>CP: OK

    CP-->>FE: Set cookies (httpOnly, secure)<br/>{access_token, refresh_token}
    FE-->>U: Redirect to dashboard
```

### 4.2 API Key Validation Flow

```mermaid
sequenceDiagram
    autonumber
    participant C as API Client
    participant K as Kong Gateway
    participant CP as Control Plane
    participant RD as Redis
    participant DB as PostgreSQL

    C->>K: Request with Authorization: Bearer sawt_live_...

    K->>CP: POST /internal/validate-key<br/>{api_key}

    alt Cache Hit
        CP->>RD: GET apikey:{hash}
        RD-->>CP: Cached key data
    else Cache Miss
        CP->>RD: GET apikey:{hash}
        RD-->>CP: nil
        CP->>DB: SELECT * FROM api_keys WHERE key_hash = ?
        DB-->>CP: Key record
        CP->>RD: SET apikey:{hash} {data} EX 300
        RD-->>CP: OK
    end

    alt Key Valid
        CP-->>K: 200 OK<br/>{workspace_id, org_id, scopes, tier}
        K->>K: Set X-Workspace-ID header
        K->>CP: Forward request
        CP-->>C: API Response
    else Key Invalid/Revoked
        CP-->>K: 401 Unauthorized
        K-->>C: 401 Invalid API Key
    end
```

### 4.3 SSO/SAML Flow

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant FE as Web App
    participant CP as Control Plane
    participant WO as WorkOS
    participant IDP as Identity Provider
    participant DB as PostgreSQL

    U->>FE: Click "Enterprise SSO"
    FE->>CP: POST /v1/auth/sso<br/>{email, domain}
    CP->>WO: Get SSO authorization URL
    WO->>WO: Lookup connection by domain
    WO-->>CP: SSO URL for IdP
    CP-->>FE: Redirect URL

    FE->>IDP: Redirect to IdP login
    IDP->>IDP: Authenticate user
    IDP-->>FE: SAML Response

    FE->>WO: POST /sso/token<br/>{saml_response}
    WO->>WO: Validate SAML assertion
    WO-->>FE: User profile + tokens

    FE->>CP: POST /v1/auth/workos-callback<br/>{profile, tokens}

    alt New User
        CP->>WO: Get organization details
        WO-->>CP: Org info
        CP->>DB: Create organization
        CP->>DB: Create user with SSO identity
    else Existing User
        CP->>DB: Update SSO identity
    end

    CP->>DB: Get or create workspace membership
    DB-->>CP: Membership with role mapping

    CP-->>FE: Session cookies
    FE-->>U: Logged in
```

### 4.4 JWT Verification Pseudocode

```go
// internal/auth/service/jwt_manager.go

package service

import (
    "context"
    "crypto/rsa"
    "fmt"
    "time"

    "github.com/golang-jwt/jwt/v5"
)

// JWTManager handles JWT token operations
type JWTManager struct {
    privateKey *rsa.PrivateKey
    publicKey  *rsa.PublicKey
    issuer     string
    accessTTL  time.Duration
    refreshTTL time.Duration
}

// Claims represents JWT claims
type Claims struct {
    jwt.RegisteredClaims
    UserID         string   `json:"user_id"`
    OrganizationID string   `json:"org_id"`
    WorkspaceID    string   `json:"workspace_id"`
    Roles          []string `json:"roles"`
    Permissions    []string `json:"permissions"`
    SessionID      string   `json:"session_id"`
}

// GenerateTokenPair creates access and refresh tokens
func (m *JWTManager) GenerateTokenPair(ctx context.Context, user *User, org *Organization) (*TokenPair, error) {
    sessionID := generateUUID()

    // Access token
    accessClaims := Claims{
        RegisteredClaims: jwt.RegisteredClaims{
            Subject:   user.ID,
            Issuer:    m.issuer,
            Audience:  jwt.ClaimStrings{"sawt-api", "sawt-console"},
            ExpiresAt: jwt.NewNumericDate(time.Now().Add(m.accessTTL)),
            IssuedAt:  jwt.NewNumericDate(time.Now()),
            ID:        generateUUID(),
        },
        UserID:         user.ID,
        OrganizationID: org.ID,
        Roles:          user.Roles,
        Permissions:    user.Permissions,
        SessionID:      sessionID,
    }

    accessToken := jwt.NewWithClaims(jwt.SigningMethodRS256, accessClaims)
    accessString, err := accessToken.SignedString(m.privateKey)
    if err != nil {
        return nil, fmt.Errorf("signing access token: %w", err)
    }

    // Refresh token
    refreshClaims := jwt.RegisteredClaims{
        Subject:   user.ID,
        Issuer:    m.issuer,
        ExpiresAt: jwt.NewNumericDate(time.Now().Add(m.refreshTTL)),
        IssuedAt:  jwt.NewNumericDate(time.Now()),
        ID:        sessionID,
    }

    refreshToken := jwt.NewWithClaims(jwt.SigningMethodRS256, refreshClaims)
    refreshString, err := refreshToken.SignedString(m.privateKey)
    if err != nil {
        return nil, fmt.Errorf("signing refresh token: %w", err)
    }

    return &TokenPair{
        AccessToken:  accessString,
        RefreshToken: refreshString,
        ExpiresIn:    int64(m.accessTTL.Seconds()),
        SessionID:    sessionID,
    }, nil
}

// ValidateToken verifies and parses a JWT token
func (m *JWTManager) ValidateToken(ctx context.Context, tokenString string) (*Claims, error) {
    token, err := jwt.ParseWithClaims(tokenString, &Claims{}, func(token *jwt.Token) (interface{}, error) {
        // Validate signing method
        if _, ok := token.Method.(*jwt.SigningMethodRSA); !ok {
            return nil, fmt.Errorf("unexpected signing method: %v", token.Header["alg"])
        }
        return m.publicKey, nil
    },
        jwt.WithIssuer(m.issuer),
        jwt.WithValidMethods([]string{"RS256"}),
    )

    if err != nil {
        switch {
        case errors.Is(err, jwt.ErrTokenExpired):
            return nil, ErrTokenExpired
        case errors.Is(err, jwt.ErrTokenNotValidYet):
            return nil, ErrTokenNotValid
        case errors.Is(err, jwt.ErrTokenMalformed):
            return nil, ErrTokenMalformed
        default:
            return nil, fmt.Errorf("parsing token: %w", err)
        }
    }

    if !token.Valid {
        return nil, ErrInvalidToken
    }

    claims, ok := token.Claims.(*Claims)
    if !ok {
        return nil, ErrInvalidClaims
    }

    // Check session revocation in Redis
    revoked, err := m.isSessionRevoked(ctx, claims.SessionID)
    if err != nil {
        return nil, fmt.Errorf("checking session revocation: %w", err)
    }
    if revoked {
        return nil, ErrSessionRevoked
    }

    return claims, nil
}

// RefreshTokens generates new token pair from valid refresh token
func (m *JWTManager) RefreshTokens(ctx context.Context, refreshToken string) (*TokenPair, error) {
    // Parse refresh token
    token, err := jwt.Parse(refreshToken, func(token *jwt.Token) (interface{}, error) {
        if _, ok := token.Method.(*jwt.SigningMethodRSA); !ok {
            return nil, fmt.Errorf("unexpected signing method: %v", token.Header["alg"])
        }
        return m.publicKey, nil
    })

    if err != nil || !token.Valid {
        return nil, ErrInvalidRefreshToken
    }

    claims, ok := token.Claims.(jwt.MapClaims)
    if !ok {
        return nil, ErrInvalidClaims
    }

    sessionID, _ := claims["jti"].(string)
    userID, _ := claims["sub"].(string)

    // Validate session exists and is not revoked
    session, err := m.getSession(ctx, sessionID)
    if err != nil {
        return nil, err
    }

    if session.Revoked {
        return nil, ErrSessionRevoked
    }

    // Get user and org
    user, err := m.userRepo.GetByID(ctx, userID)
    if err != nil {
        return nil, err
    }

    org, err := m.orgRepo.GetByID(ctx, session.OrganizationID)
    if err != nil {
        return nil, err
    }

    // Generate new token pair
    return m.GenerateTokenPair(ctx, user, org)
}
```

---

## 5. Rate Limiting Design

### 5.1 Architecture Overview

```mermaid
flowchart TB
    subgraph Client["API Client"]
        REQ[API Request]
    end

    subgraph Gateway["Kong Gateway"]
        RL[Rate Limiting Plugin]
    end

    subgraph RedisCluster["Redis Cluster"]
        subgraph Window1["Sliding Window
org:abc123"]
            C1[Counter: 45]
            E1[Expiry: 45s]
        end

        subgraph Window2["Sliding Window
org:def456"]
            C2[Counter: 120]
            E2[Expiry: 30s]
        end

        subgraph Config["Rate Config"]
            TIER1[Free: 20/min]
            TIER2[Starter: 100/min]
            TIER3[Growth: 500/min]
        end
    end

    REQ --> RL
    RL -->|INCR rate:{org_id}:{window}| RedisCluster
    RL -->|GET rate:{org_id}:{window}| RedisCluster
    RL -->|TTL rate:{org_id}:{window}| RedisCluster

    RL -->|X-RateLimit-*| REQ
```

### 5.2 Sliding Window Algorithm

```go
// internal/shared/ratelimit/sliding_window.go

package ratelimit

import (
    "context"
    "fmt"
    "strconv"
    "time"

    "github.com/redis/go-redis/v9"
)

// SlidingWindow implements sliding window rate limiting
type SlidingWindow struct {
    redis      *redis.Client
    windowSize time.Duration
    limit      int64
}

// RateLimitResult contains the result of a rate limit check
type RateLimitResult struct {
    Allowed       bool
    Limit         int64
    Remaining     int64
    ResetAt       time.Time
    RetryAfter    time.Duration
    Window        string
}

// Check evaluates if a request is within rate limits
func (sw *SlidingWindow) Check(ctx context.Context, key string, now time.Time) (*RateLimitResult, error) {
    windowStart := now.Truncate(sw.windowSize)
    windowKey := fmt.Sprintf("ratelimit:%s:%d", key, windowStart.Unix())

    pipe := sw.redis.Pipeline()
    incrCmd := pipe.Incr(ctx, windowKey)
    expireCmd := pipe.Expire(ctx, windowKey, sw.windowSize)

    _, err := pipe.Exec(ctx)
    if err != nil {
        return nil, fmt.Errorf("redis pipeline: %w", err)
    }

    currentCount := incrCmd.Val()

    // Set expiry on first request
    if currentCount == 1 {
        expireCmd.Result()
    }

    allowed := currentCount <= sw.limit
    remaining := sw.limit - currentCount
    if remaining < 0 {
        remaining = 0
    }

    resetAt := windowStart.Add(sw.windowSize)
    var retryAfter time.Duration
    if !allowed {
        retryAfter = time.Until(resetAt)
    }

    return &RateLimitResult{
        Allowed:    allowed,
        Limit:      sw.limit,
        Remaining:  remaining,
        ResetAt:    resetAt,
        RetryAfter: retryAfter,
        Window:     windowKey,
    }, nil
}

// CheckWithPreviousWindow implements sliding window with previous window weighting
func (sw *SlidingWindow) CheckWithPreviousWindow(ctx context.Context, key string, now time.Time) (*RateLimitResult, error) {
    currentWindow := now.Truncate(sw.windowSize)
    previousWindow := currentWindow.Add(-sw.windowSize)

    currentKey := fmt.Sprintf("ratelimit:%s:%d", key, currentWindow.Unix())
    previousKey := fmt.Sprintf("ratelimit:%s:%d", key, previousWindow.Unix())

    pipe := sw.redis.Pipeline()
    currentCmd := pipe.Get(ctx, currentKey)
    previousCmd := pipe.Get(ctx, previousKey)
    pipe.Incr(ctx, currentKey)
    pipe.Expire(ctx, currentKey, sw.windowSize*2)

    _, err := pipe.Exec(ctx)
    if err != nil && err != redis.Nil {
        return nil, fmt.Errorf("redis pipeline: %w", err)
    }

    var currentCount, previousCount int64

    if currentCmd.Err() == nil {
        currentCount, _ = strconv.ParseInt(currentCmd.Val(), 10, 64)
    }
    if previousCmd.Err() == nil {
        previousCount, _ = strconv.ParseInt(previousCmd.Val(), 10, 64)
    }

    // Calculate weighted count
    timeIntoWindow := now.Sub(currentWindow)
    weight := 1.0 - (float64(timeIntoWindow) / float64(sw.windowSize))
    weightedCount := float64(currentCount) + float64(previousCount)*weight

    allowed := int64(weightedCount) < sw.limit
    remaining := sw.limit - int64(weightedCount)
    if remaining < 0 {
        remaining = 0
    }

    return &RateLimitResult{
        Allowed:   allowed,
        Limit:     sw.limit,
        Remaining: remaining,
        ResetAt:   currentWindow.Add(sw.windowSize),
    }, nil
}

// RateLimitMiddleware creates a Gin middleware for rate limiting
func RateLimitMiddleware(rl *RateLimiter) gin.HandlerFunc {
    return func(c *gin.Context) {
        // Extract identifier (API key or user ID)
        identifier := c.GetString("workspace_id")
        if identifier == "" {
            identifier = c.GetString("user_id")
        }
        if identifier == "" {
            identifier = c.ClientIP()
        }

        // Get tier from context
        tier := c.GetString("plan_tier")
        if tier == "" {
            tier = "free"
        }

        // Build rate limit key
        key := fmt.Sprintf("%s:%s:%s", tier, identifier, c.Request.Method)

        result, err := rl.Check(c.Request.Context(), key, time.Now())
        if err != nil {
            // Fail open or closed based on configuration
            if rl.config.FailClosed {
                c.AbortWithStatusJSON(500, ErrorResponse{
                    Error: ErrorDetail{
                        Code:    "RATE_LIMIT_ERROR",
                        Message: "Rate limiting service unavailable",
                    },
                })
                return
            }
            // Fail open - allow request
            c.Next()
            return
        }

        // Set rate limit headers
        c.Header("X-RateLimit-Limit", strconv.FormatInt(result.Limit, 10))
        c.Header("X-RateLimit-Remaining", strconv.FormatInt(result.Remaining, 10))
        c.Header("X-RateLimit-Reset", strconv.FormatInt(result.ResetAt.Unix(), 10))
        c.Header("X-RateLimit-Window", rl.windowSize.String())

        if !result.Allowed {
            c.Header("Retry-After", strconv.FormatInt(int64(result.RetryAfter.Seconds()), 10))
            c.AbortWithStatusJSON(429, ErrorResponse{
                Error: ErrorDetail{
                    Code:    "RATE_LIMIT_EXCEEDED",
                    Message: fmt.Sprintf("Rate limit exceeded. Retry after %v", result.RetryAfter),
                    Details: map[string]interface{}{
                        "limit":     result.Limit,
                        "reset_at":  result.ResetAt,
                        "retry_after_seconds": int(result.RetryAfter.Seconds()),
                    },
                },
            })
            return
        }

        c.Next()
    }
}
```

### 5.3 Tier-Based Rate Limits

| Tier | Requests/Min | Requests/Hour | Requests/Day | Burst |
|------|--------------|---------------|--------------|-------|
| Free | 20 | 100 | 500 | 5 |
| Starter | 100 | 1,000 | 10,000 | 20 |
| Growth | 500 | 5,000 | 50,000 | 50 |
| Pro | 2,000 | 20,000 | 200,000 | 100 |
| Business | 10,000 | 100,000 | 1,000,000 | 500 |
| Enterprise | 50,000 | 500,000 | Unlimited | 1,000 |

### 5.4 Concurrency Limiting

```go
// internal/shared/ratelimit/concurrency.go

package ratelimit

import (
    "context"
    "fmt"
    "time"

    "github.com/redis/go-redis/v9"
)

// ConcurrencyLimiter limits concurrent requests per client
type ConcurrencyLimiter struct {
    redis     *redis.Client
    keyPrefix string
    maxConcurrent int64
    ttl       time.Duration
}

// Acquire attempts to acquire a concurrency slot
func (cl *ConcurrencyLimiter) Acquire(ctx context.Context, key string) (bool, *Slot, error) {
    slotKey := fmt.Sprintf("%s:%s", cl.keyPrefix, key)

    // Use Redis Lua script for atomic operation
    script := `
        local current = redis.call('GET', KEYS[1])
        if current == false then
            current = 0
        else
            current = tonumber(current)
        end

        if current < tonumber(ARGV[1]) then
            redis.call('INCR', KEYS[1])
            redis.call('EXPIRE', KEYS[1], ARGV[2])
            return {1, current + 1}
        else
            return {0, current}
        end
    `

    result, err := cl.redis.Eval(ctx, script, []string{slotKey}, cl.maxConcurrent, int(cl.ttl.Seconds())).Result()
    if err != nil {
        return false, nil, err
    }

    values := result.([]interface{})
    acquired := values[0].(int64) == 1
    currentSlot := values[1].(int64)

    if !acquired {
        return false, nil, nil
    }

    slot := &Slot{
        key:       slotKey,
        slotID:    currentSlot,
        redis:     cl.redis,
        released:  false,
    }

    return true, slot, nil
}

// Slot represents an acquired concurrency slot
type Slot struct {
    key      string
    slotID   int64
    redis    *redis.Client
    released bool
}

// Release returns the concurrency slot
func (s *Slot) Release(ctx context.Context) error {
    if s.released {
        return nil
    }

    script := `
        local current = redis.call('GET', KEYS[1])
        if current ~= false then
            current = tonumber(current)
            if current > 0 then
                redis.call('DECR', KEYS[1])
            end
        end
        return 1
    `

    _, err := s.redis.Eval(ctx, script, []string{s.key}).Result()
    if err != nil {
        return err
    }

    s.released = true
    return nil
}
```

---

## 6. API Key Management

### 6.1 Key Generation and Storage

```mermaid
flowchart TB
    subgraph Generation["Key Generation"]
        PREFIX[Prefix: sawt_live_ / sawt_test_]
        RANDOM[32-byte random
CSPRNG]
        FULL[Full Key: sawt_live_abc123...]
    end

    subgraph Storage["Storage"]
        HASH[SHA-256 Hash
+ bcrypt]
        META[PostgreSQL
api_keys table]
        CACHE[Redis Cache
TTL: 5 min]
    end

    subgraph Validation["Validation Flow"]
        INPUT[Input Key]
        LOOKUP[Lookup by Hash]
        VERIFY[bcrypt Verify]
        RETURN[Return Context]
    end

    PREFIX --> FULL
    RANDOM --> FULL

    FULL --> HASH
    HASH --> META
    META --> CACHE

    INPUT --> LOOKUP
    LOOKUP --> VERIFY
    VERIFY --> RETURN
```

### 6.2 Key Generation Implementation

```go
// internal/apikey/service/key_service.go

package service

import (
    "context"
    "crypto/rand"
    "crypto/sha256"
    "encoding/base64"
    "encoding/hex"
    "fmt"
    "strings"
    "time"

    "golang.org/x/crypto/bcrypt"
)

const (
    KeyPrefixLive = "sawt_live_"
    KeyPrefixTest = "sawt_test_"
    KeyLength     = 48  // After prefix
    KeyCost       = 12  // bcrypt cost
)

// APIKeyService handles API key operations
type APIKeyService struct {
    repo  Repository
    cache Cache
}

// GenerateKey creates a new API key
func (s *APIKeyService) GenerateKey(ctx context.Context, req GenerateKeyRequest) (*APIKey, string, error) {
    // Generate random bytes
    randomBytes := make([]byte, 32)
    if _, err := rand.Read(randomBytes); err != nil {
        return nil, "", fmt.Errorf("generating random bytes: %w", err)
    }

    // Create key with prefix
    prefix := KeyPrefixLive
    if req.IsTest {
        prefix = KeyPrefixTest
    }

    // Format: sawt_live_{workspace_short_id}_{random}
    shortID := generateShortID(req.WorkspaceID)
    randomPart := base64.RawURLEncoding.EncodeToString(randomBytes)[:32]

    fullKey := fmt.Sprintf("%s%s_%s", prefix, shortID, randomPart)

    // Hash for storage
    keyHash := hashKey(fullKey)

    // bcrypt the hash for verification
    bcryptHash, err := bcrypt.GenerateFromPassword([]byte(keyHash), KeyCost)
    if err != nil {
        return nil, "", fmt.Errorf("hashing key: %w", err)
    }

    // Create key record
    apiKey := &APIKey{
        ID:            generateUUID(),
        WorkspaceID:   req.WorkspaceID,
        OrganizationID: req.OrganizationID,
        KeyHash:       string(bcryptHash),
        KeyPreview:    generatePreview(fullKey),
        Name:          req.Name,
        Scopes:        req.Scopes,
        RateLimitTier: req.RateLimitTier,
        IsTest:        req.IsTest,
        ExpiresAt:     req.ExpiresAt,
        CreatedBy:     req.CreatedBy,
        CreatedAt:     time.Now(),
        LastUsedAt:    nil,
    }

    // Save to database
    if err := s.repo.Create(ctx, apiKey); err != nil {
        return nil, "", fmt.Errorf("saving key: %w", err)
    }

    // Invalidate cache
    s.cache.Delete(ctx, cacheKey(keyHash))

    // Return key (only time full key is available)
    return apiKey, fullKey, nil
}

// ValidateKey validates an API key and returns context
func (s *APIKeyService) ValidateKey(ctx context.Context, key string) (*KeyValidationResult, error) {
    // Validate format
    if !isValidKeyFormat(key) {
        return nil, ErrInvalidKeyFormat
    }

    // Compute hash for lookup
    keyHash := hashKey(key)

    // Check cache first
    cached, err := s.cache.Get(ctx, cacheKey(keyHash))
    if err == nil && cached != nil {
        return cached, nil
    }

    // Lookup in database by scanning (we store bcrypt hash, so we need to check each)
    // Optimization: store a fast hash prefix for lookup
    prefix := keyHash[:16]
    keys, err := s.repo.FindByPrefix(ctx, prefix)
    if err != nil {
        return nil, fmt.Errorf("finding key: %w", err)
    }

    // Verify bcrypt hash
    var matchedKey *APIKey
    for _, k := range keys {
        if err := bcrypt.CompareHashAndPassword([]byte(k.KeyHash), []byte(keyHash)); err == nil {
            matchedKey = k
            break
        }
    }

    if matchedKey == nil {
        return nil, ErrInvalidAPIKey
    }

    // Check if revoked or expired
    if matchedKey.RevokedAt != nil {
        return nil, ErrKeyRevoked
    }

    if matchedKey.ExpiresAt != nil && matchedKey.ExpiresAt.Before(time.Now()) {
        return nil, ErrKeyExpired
    }

    // Update last used (async)
    go s.repo.UpdateLastUsed(context.Background(), matchedKey.ID)

    result := &KeyValidationResult{
        KeyID:          matchedKey.ID,
        WorkspaceID:    matchedKey.WorkspaceID,
        OrganizationID: matchedKey.OrganizationID,
        Scopes:         matchedKey.Scopes,
        RateLimitTier:  matchedKey.RateLimitTier,
        IsTest:         matchedKey.IsTest,
    }

    // Cache result
    s.cache.Set(ctx, cacheKey(keyHash), result, 5*time.Minute)

    return result, nil
}

// RotateKey creates a new key and schedules old key for deletion
func (s *APIKeyService) RotateKey(ctx context.Context, keyID string, gracePeriod time.Duration) (*APIKey, string, error) {
    // Get existing key
    oldKey, err := s.repo.GetByID(ctx, keyID)
    if err != nil {
        return nil, "", err
    }

    // Generate new key with same permissions
    req := GenerateKeyRequest{
        WorkspaceID:    oldKey.WorkspaceID,
        OrganizationID: oldKey.OrganizationID,
        Name:           fmt.Sprintf("%s (Rotated)", oldKey.Name),
        Scopes:         oldKey.Scopes,
        RateLimitTier:  oldKey.RateLimitTier,
        IsTest:         oldKey.IsTest,
    }

    newKey, fullKey, err := s.GenerateKey(ctx, req)
    if err != nil {
        return nil, "", err
    }

    // Schedule old key revocation
    expiresAt := time.Now().Add(gracePeriod)
    oldKey.ExpiresAt = &expiresAt
    oldKey.RotatedToKeyID = &newKey.ID

    if err := s.repo.Update(ctx, oldKey); err != nil {
        return nil, "", err
    }

    return newKey, fullKey, nil
}

// Helper functions

func hashKey(key string) string {
    hash := sha256.Sum256([]byte(key))
    return hex.EncodeToString(hash[:])
}

func generatePreview(key string) string {
    // Show first 8 and last 4 characters
    if len(key) < 16 {
        return "****"
    }
    return key[:8] + "..." + key[len(key)-4:]
}

func isValidKeyFormat(key string) bool {
    return strings.HasPrefix(key, KeyPrefixLive) || strings.HasPrefix(key, KeyPrefixTest)
}

func cacheKey(keyHash string) string {
    return fmt.Sprintf("apikey:%s", keyHash)
}

func generateShortID(workspaceID string) string {
    // Generate a short identifier from workspace ID
    hash := sha256.Sum256([]byte(workspaceID))
    return hex.EncodeToString(hash[:])[:8]
}
```

### 6.3 API Key Database Schema

```sql
-- API Keys table
CREATE TABLE api_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id),
    organization_id UUID NOT NULL REFERENCES organizations(id),

    -- Key storage (hashed)
    key_hash VARCHAR(255) NOT NULL UNIQUE,
    key_prefix VARCHAR(16) NOT NULL,  -- First 16 chars of SHA-256 for lookup
    key_preview VARCHAR(20) NOT NULL, -- Display purposes: sawt_live_abc1...xyz9

    -- Metadata
    name VARCHAR(255) NOT NULL,
    description TEXT,

    -- Permissions
    scopes JSONB NOT NULL DEFAULT '[]',
    rate_limit_tier VARCHAR(50) NOT NULL DEFAULT 'free',

    -- Status
    is_test BOOLEAN NOT NULL DEFAULT false,
    revoked_at TIMESTAMP WITH TIME ZONE,
    expires_at TIMESTAMP WITH TIME ZONE,

    -- Rotation tracking
    rotated_to_key_id UUID REFERENCES api_keys(id),
    rotated_at TIMESTAMP WITH TIME ZONE,

    -- Audit
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMP WITH TIME ZONE,

    -- Indexes
    CONSTRAINT valid_rotation CHECK (rotated_to_key_id != id)
);

-- Indexes for performance
CREATE INDEX idx_api_keys_workspace ON api_keys(workspace_id);
CREATE INDEX idx_api_keys_org ON api_keys(organization_id);
CREATE INDEX idx_api_keys_prefix ON api_keys(key_prefix);
CREATE INDEX idx_api_keys_hash ON api_keys(key_hash);
CREATE INDEX idx_api_keys_active ON api_keys(workspace_id) WHERE revoked_at IS NULL;

-- API Key Usage Log
CREATE TABLE api_key_usage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key_id UUID NOT NULL REFERENCES api_keys(id),
    workspace_id UUID NOT NULL,

    request_method VARCHAR(10) NOT NULL,
    request_path VARCHAR(500) NOT NULL,
    request_ip INET,

    response_status INTEGER,
    credits_consumed INTEGER DEFAULT 0,

    request_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    latency_ms INTEGER
) PARTITION BY RANGE (request_at);

-- Create monthly partitions
CREATE TABLE api_key_usage_2024_01 PARTITION OF api_key_usage
    FOR VALUES FROM ('2024-01-01') TO ('2024-02-01');

-- Indexes
CREATE INDEX idx_api_key_usage_key ON api_key_usage(key_id, request_at DESC);
CREATE INDEX idx_api_key_usage_workspace ON api_key_usage(workspace_id, request_at DESC);
```

---

## 7. Workspace Management

### 7.1 Workspace Architecture

```mermaid
flowchart TB
    subgraph Workspace["Workspace"]
        WS[Workspace Entity]

        subgraph Members["Members"]
            OWNER[Owner]
            ADMIN[Admin]
            MEMBER[Member]
            VIEWER[Viewer]
        end

        subgraph Resources["Resources"]
            API_KEYS[API Keys]
            WEBHOOKS[Webhooks]
            VOICES[Custom Voices]
            AGENTS[Agents]
        end

        subgraph Settings["Settings"]
            BILLING[Billing Settings]
            SECURITY[Security Policies]
            INTEGRATIONS[Integrations]
        end
    end

    subgraph RBAC["RBAC System"]
        PERMS[Permission Matrix]
        ROLES[Role Definitions]
        CHECK[Permission Check]
    end

    WS --> Members
    WS --> Resources
    WS --> Settings

    Members --> RBAC
    RBAC --> Resources
```

### 7.2 RBAC Permission Matrix

| Permission | Owner | Admin | Member | Viewer |
|------------|-------|-------|--------|--------|
| **Workspace** |
| View workspace | ✅ | ✅ | ✅ | ✅ |
| Update settings | ✅ | ✅ | ❌ | ❌ |
| Delete workspace | ✅ | ❌ | ❌ | ❌ |
| **Members** |
| View members | ✅ | ✅ | ✅ | ✅ |
| Invite members | ✅ | ✅ | ❌ | ❌ |
| Remove members | ✅ | ✅ | ❌ | ❌ |
| Update roles | ✅ | ✅ | ❌ | ❌ |
| **API Keys** |
| View keys | ✅ | ✅ | ✅ | ❌ |
| Create keys | ✅ | ✅ | ✅ | ❌ |
| Revoke keys | ✅ | ✅ | ✅ | ❌ |
| **Billing** |
| View usage | ✅ | ✅ | ✅ | ❌ |
| View invoices | ✅ | ✅ | ❌ | ❌ |
| Update subscription | ✅ | ✅ | ❌ | ❌ |
| **Webhooks** |
| View endpoints | ✅ | ✅ | ✅ | ❌ |
| Create endpoints | ✅ | ✅ | ✅ | ❌ |
| Delete endpoints | ✅ | ✅ | ✅ | ❌ |
| **Voices** |
| View voices | ✅ | ✅ | ✅ | ✅ |
| Create voices | ✅ | ✅ | ✅ | ❌ |
| Delete voices | ✅ | ✅ | ✅ | ❌ |
| **Agents** |
| View agents | ✅ | ✅ | ✅ | ✅ |
| Create agents | ✅ | ✅ | ✅ | ❌ |
| Delete agents | ✅ | ✅ | ❌ | ❌ |

### 7.3 Workspace Service Implementation

```go
// internal/workspace/service/workspace_service.go

package service

import (
    "context"
    "fmt"
    "time"

    "github.com/google/uuid"
)

// WorkspaceService handles workspace operations
type WorkspaceService struct {
    repo        Repository
    authService AuthService
    billingService BillingService
}

// CreateWorkspace creates a new workspace
func (s *WorkspaceService) CreateWorkspace(ctx context.Context, req CreateWorkspaceRequest) (*Workspace, error) {
    // Validate user can create workspace
    user, err := s.authService.GetUser(ctx, req.CreatedBy)
    if err != nil {
        return nil, err
    }

    // Check workspace limits for organization
    count, err := s.repo.CountByOrganization(ctx, req.OrganizationID)
    if err != nil {
        return nil, err
    }

    // Get subscription tier limits
    sub, err := s.billingService.GetSubscription(ctx, req.OrganizationID)
    if err != nil {
        return nil, err
    }

    maxWorkspaces := getMaxWorkspacesForTier(sub.Tier)
    if count >= maxWorkspaces {
        return nil, ErrWorkspaceLimitExceeded
    }

    workspace := &Workspace{
        ID:             uuid.New().String(),
        OrganizationID: req.OrganizationID,
        Name:           req.Name,
        Slug:           generateSlug(req.Name),
        Description:    req.Description,
        Settings: WorkspaceSettings{
            DefaultVoiceID: req.DefaultVoiceID,
            WebhookURL:     req.WebhookURL,
            SecurityPolicy: SecurityPolicy{
                RequireMFA:        false,
                AllowedDomains:    []string{},
                IPAllowlist:       []string{},
                SessionDuration:   24 * time.Hour,
            },
        },
        CreatedBy: req.CreatedBy,
        CreatedAt: time.Now(),
        Status:    WorkspaceStatusActive,
    }

    // Create workspace
    if err := s.repo.Create(ctx, workspace); err != nil {
        return nil, fmt.Errorf("creating workspace: %w", err)
    }

    // Add creator as owner
    membership := &WorkspaceMembership{
        ID:          uuid.New().String(),
        WorkspaceID: workspace.ID,
        UserID:      req.CreatedBy,
        Role:        RoleOwner,
        InvitedBy:   req.CreatedBy,
        JoinedAt:    time.Now(),
        Status:      MembershipStatusActive,
    }

    if err := s.repo.AddMember(ctx, membership); err != nil {
        return nil, fmt.Errorf("adding owner: %w", err)
    }

    return workspace, nil
}

// InviteMember invites a user to a workspace
func (s *WorkspaceService) InviteMember(ctx context.Context, req InviteMemberRequest) (*Invitation, error) {
    // Check inviter has permission
    hasPerm, err := s.HasPermission(ctx, req.WorkspaceID, req.InvitedBy, PermissionInviteMembers)
    if err != nil {
        return nil, err
    }
    if !hasPerm {
        return nil, ErrPermissionDenied
    }

    // Check if user already member
    existing, _ := s.repo.GetMembership(ctx, req.WorkspaceID, req.Email)
    if existing != nil {
        return nil, ErrAlreadyMember
    }

    // Check seat limits
    memberCount, err := s.repo.CountActiveMembers(ctx, req.WorkspaceID)
    if err != nil {
        return nil, err
    }

    workspace, err := s.repo.GetByID(ctx, req.WorkspaceID)
    if err != nil {
        return nil, err
    }

    sub, err := s.billingService.GetSubscription(ctx, workspace.OrganizationID)
    if err != nil {
        return nil, err
    }

    maxSeats := getMaxSeatsForTier(sub.Tier)
    if memberCount >= maxSeats {
        return nil, ErrSeatLimitExceeded
    }

    // Validate role assignment permission
    if !canAssignRole(req.Role, req.InvitedByRole) {
        return nil, ErrCannotAssignRole
    }

    invitation := &Invitation{
        ID:          uuid.New().String(),
        WorkspaceID: req.WorkspaceID,
        Email:       req.Email,
        Role:        req.Role,
        InvitedBy:   req.InvitedBy,
        Token:       generateSecureToken(),
        ExpiresAt:   time.Now().Add(7 * 24 * time.Hour),
        CreatedAt:   time.Now(),
        Status:      InvitationStatusPending,
    }

    if err := s.repo.CreateInvitation(ctx, invitation); err != nil {
        return nil, err
    }

    // Send invitation email (async)
    go s.sendInvitationEmail(context.Background(), invitation)

    return invitation, nil
}

// AcceptInvitation accepts a workspace invitation
func (s *WorkspaceService) AcceptInvitation(ctx context.Context, token string, userID string) error {
    invitation, err := s.repo.GetInvitationByToken(ctx, token)
    if err != nil {
        return err
    }

    if invitation.Status != InvitationStatusPending {
        return ErrInvitationAlreadyUsed
    }

    if time.Now().After(invitation.ExpiresAt) {
        return ErrInvitationExpired
    }

    // Get user by ID
    user, err := s.authService.GetUser(ctx, userID)
    if err != nil {
        return err
    }

    // Verify email matches
    if user.Email != invitation.Email {
        return ErrInvitationEmailMismatch
    }

    // Create membership
    membership := &WorkspaceMembership{
        ID:          uuid.New().String(),
        WorkspaceID: invitation.WorkspaceID,
        UserID:      userID,
        Role:        invitation.Role,
        InvitedBy:   invitation.InvitedBy,
        JoinedAt:    time.Now(),
        Status:      MembershipStatusActive,
    }

    if err := s.repo.AddMember(ctx, membership); err != nil {
        return err
    }

    // Mark invitation as accepted
    invitation.Status = InvitationStatusAccepted
    invitation.AcceptedAt = time.Now()
    invitation.AcceptedBy = userID

    return s.repo.UpdateInvitation(ctx, invitation)
}

// HasPermission checks if a user has a specific permission
func (s *WorkspaceService) HasPermission(ctx context.Context, workspaceID, userID string, perm Permission) (bool, error) {
    membership, err := s.repo.GetMembership(ctx, workspaceID, userID)
    if err != nil {
        return false, err
    }

    if membership.Status != MembershipStatusActive {
        return false, nil
    }

    // Check permission matrix
    return hasPermissionForRole(membership.Role, perm), nil
}

// Permission checking helper
func hasPermissionForRole(role Role, perm Permission) bool {
    permissions := RolePermissions[role]
    for _, p := range permissions {
        if p == perm || p == PermissionAll {
            return true
        }
    }
    return false
}
```

### 7.4 Database Schema

```sql
-- Workspaces table
CREATE TABLE workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id),

    -- Basic info
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(255) NOT NULL UNIQUE,
    description TEXT,

    -- Settings (JSONB for flexibility)
    settings JSONB NOT NULL DEFAULT '{}',

    -- Status
    status VARCHAR(50) NOT NULL DEFAULT 'active',
    suspended_at TIMESTAMP WITH TIME ZONE,
    suspension_reason TEXT,

    -- Audit
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMP WITH TIME ZONE,

    UNIQUE(organization_id, slug)
);

CREATE INDEX idx_workspaces_org ON workspaces(organization_id);
CREATE INDEX idx_workspaces_slug ON workspaces(slug);

-- Workspace memberships
CREATE TABLE workspace_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id),
    user_id UUID NOT NULL REFERENCES users(id),

    role VARCHAR(50) NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'viewer')),

    -- Invitations
    invited_by UUID REFERENCES users(id),
    invited_at TIMESTAMP WITH TIME ZONE,
    joined_at TIMESTAMP WITH TIME ZONE,

    -- Status
    status VARCHAR(50) NOT NULL DEFAULT 'active',
    left_at TIMESTAMP WITH TIME ZONE,

    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

    UNIQUE(workspace_id, user_id)
);

CREATE INDEX idx_memberships_workspace ON workspace_memberships(workspace_id);
CREATE INDEX idx_memberships_user ON workspace_memberships(user_id);
CREATE INDEX idx_memberships_active ON workspace_memberships(workspace_id, status) WHERE status = 'active';

-- Invitations
CREATE TABLE workspace_invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id),

    email VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL,

    token VARCHAR(255) NOT NULL UNIQUE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,

    invited_by UUID NOT NULL REFERENCES users(id),
    invited_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

    status VARCHAR(50) NOT NULL DEFAULT 'pending',
    accepted_by UUID REFERENCES users(id),
    accepted_at TIMESTAMP WITH TIME ZONE,

    UNIQUE(workspace_id, email) WHERE status = 'pending'
);

CREATE INDEX idx_invitations_token ON workspace_invitations(token);
CREATE INDEX idx_invitations_workspace ON workspace_invitations(workspace_id);
```

---

## 8. Webhook Delivery System

### 8.1 Webhook Architecture

```mermaid
flowchart TB
    subgraph Events["Event Sources"]
        API[API Events]
        BILL[Billing Events]
        WS[Workspace Events]
    end

    subgraph Pipeline["Webhook Pipeline"]
        EVENTQ[Event Queue<br/>Redis/RabbitMQ]

        subgraph Delivery["Delivery Workers"]
            W1[Worker 1]
            W2[Worker 2]
            W3[Worker N]
        end

        RETRY[Retry Queue<br/>Delayed]
        DLQ[Dead Letter Queue]
    end

    subgraph Endpoints["Endpoints"]
        E1[Customer Endpoint 1]
        E2[Customer Endpoint 2]
        E3[Customer Endpoint 3]
    end

    subgraph Storage["Storage"]
        PG[(PostgreSQL<br/>Webhook Logs)]
    end

    API --> EVENTQ
    BILL --> EVENTQ
    WS --> EVENTQ

    EVENTQ --> W1
    EVENTQ --> W2
    EVENTQ --> W3

    W1 -->|Success| PG
    W1 -->|Retry| RETRY
    W1 -->|Max Retries| DLQ

    RETRY --> W1

    W1 -->|HTTPS + HMAC| E1
    W2 -->|HTTPS + HMAC| E2
    W3 -->|HTTPS + HMAC| E3
```

### 8.2 Webhook Delivery Flow

```mermaid
sequenceDiagram
    autonumber
    participant S as Source Service
    participant WH as Webhook Service
    participant Q as Event Queue
    participant W as Delivery Worker
    participant E as Endpoint
    participant DB as PostgreSQL

    S->>WH: Emit Event<br/>{type, payload}
    WH->>WH: Get active subscriptions

    loop For each subscription
        WH->>Q: Enqueue delivery<br/>{event, endpoint, attempt: 1}
    end

    W->>Q: Poll for work
    Q-->>W: Delivery job

    W->>DB: Log attempt STARTED

    W->>W: Sign payload with HMAC
    W->>E: POST /webhook<br/>X-Sawt-Signature: sha256=...

    alt Success (2xx)
        E-->>W: 200 OK
        W->>DB: Log DELIVERED
    else Retryable Error (5xx, timeout)
        E-->>W: 500 Error
        W->>DB: Log FAILED_RETRYABLE
        W->>Q: Requeue with backoff<br/>attempt+1
    else Permanent Error (4xx)
        E-->>W: 400 Bad Request
        W->>DB: Log FAILED_PERMANENT
        W->>WH: Disable endpoint
    end
```

### 8.3 Webhook Service Implementation

```go
// internal/webhook/service/webhook_service.go

package service

import (
    "bytes"
    "context"
    "crypto/hmac"
    "crypto/sha256"
    "encoding/hex"
    "encoding/json"
    "fmt"
    "io"
    "net/http"
    "time"

    "github.com/google/uuid"
)

const (
    MaxRetries     = 5
    BaseRetryDelay = 5 * time.Second
    MaxRetryDelay  = 1 * time.Hour
    RequestTimeout = 30 * time.Second
    SignatureHeader = "X-Sawt-Signature"
    EventIDHeader   = "X-Sawt-Event-ID"
    TimestampHeader = "X-Sawt-Timestamp"
)

// WebhookService handles webhook operations
type WebhookService struct {
    repo       Repository
    httpClient *http.Client
    queue      Queue
    secretKey  []byte
}

// Event represents a webhook event
type Event struct {
    ID        string          `json:"id"`
    Type      string          `json:"type"`
    Timestamp time.Time       `json:"timestamp"`
    Workspace string          `json:"workspace_id"`
    Data      json.RawMessage `json:"data"`
}

// Delivery represents a webhook delivery attempt
type Delivery struct {
    ID          string
    EventID     string
    EndpointID  string
    Status      DeliveryStatus
    Attempts    int
    LastAttempt *Attempt
    CreatedAt   time.Time
    UpdatedAt   time.Time
}

// Attempt represents a single delivery attempt
type Attempt struct {
    Number     int
    StatusCode int
    Response   string
    Error      string
    Duration   time.Duration
    Timestamp  time.Time
}

// RegisterEvent processes and dispatches an event
func (s *WebhookService) RegisterEvent(ctx context.Context, event Event) error {
    event.ID = uuid.New().String()
    event.Timestamp = time.Now()

    // Get active endpoints for this workspace and event type
    endpoints, err := s.repo.GetActiveEndpoints(ctx, event.Workspace, event.Type)
    if err != nil {
        return fmt.Errorf("getting endpoints: %w", err)
    }

    // Create delivery records and enqueue
    for _, endpoint := range endpoints {
        delivery := &Delivery{
            ID:         uuid.New().String(),
            EventID:    event.ID,
            EndpointID: endpoint.ID,
            Status:     DeliveryStatusPending,
            Attempts:   0,
            CreatedAt:  time.Now(),
        }

        if err := s.repo.CreateDelivery(ctx, delivery); err != nil {
            continue // Log and continue
        }

        job := DeliveryJob{
            DeliveryID: delivery.ID,
            Event:      event,
            Endpoint:   endpoint,
            Attempt:    1,
        }

        if err := s.queue.Enqueue(ctx, job); err != nil {
            return fmt.Errorf("enqueuing delivery: %w", err)
        }
    }

    return nil
}

// ProcessDelivery handles a single delivery attempt
func (s *WebhookService) ProcessDelivery(ctx context.Context, job DeliveryJob) error {
    endpoint := job.Endpoint
    event := job.Event

    // Update delivery status
    if err := s.repo.UpdateDeliveryStatus(ctx, job.DeliveryID, DeliveryStatusInProgress, job.Attempt); err != nil {
        return err
    }

    // Build payload
    payload := WebhookPayload{
        EventID:   event.ID,
        Type:      event.Type,
        Timestamp: event.Timestamp,
        Data:      event.Data,
    }

    body, err := json.Marshal(payload)
    if err != nil {
        return s.recordAttempt(ctx, job, nil, err)
    }

    // Sign payload
    signature := s.signPayload(body)

    // Build request
    req, err := http.NewRequestWithContext(ctx, "POST", endpoint.URL, bytes.NewReader(body))
    if err != nil {
        return s.recordAttempt(ctx, job, nil, err)
    }

    req.Header.Set("Content-Type", "application/json")
    req.Header.Set(SignatureHeader, fmt.Sprintf("sha256=%s", signature))
    req.Header.Set(EventIDHeader, event.ID)
    req.Header.Set(TimestampHeader, fmt.Sprintf("%d", event.Timestamp.Unix()))
    req.Header.Set("User-Agent", "Sawt-Webhook/1.0")

    // Send request
    start := time.Now()
    resp, err := s.httpClient.Do(req)
    duration := time.Since(start)

    if err != nil {
        return s.handleDeliveryError(ctx, job, err, duration)
    }
    defer resp.Body.Close()

    responseBody, _ := io.ReadAll(resp.Body)

    attempt := &Attempt{
        Number:     job.Attempt,
        StatusCode: resp.StatusCode,
        Response:   string(responseBody),
        Duration:   duration,
        Timestamp:  time.Now(),
    }

    // Determine outcome
    switch {
    case resp.StatusCode >= 200 && resp.StatusCode < 300:
        // Success
        return s.recordSuccess(ctx, job, attempt)

    case resp.StatusCode >= 400 && resp.StatusCode < 500:
        // Client error - disable endpoint after threshold
        return s.handleClientError(ctx, job, attempt)

    default:
        // Server error - retry
        return s.handleServerError(ctx, job, attempt)
    }
}

// signPayload creates HMAC signature
func (s *WebhookService) signPayload(payload []byte) string {
    mac := hmac.New(sha256.New, s.secretKey)
    mac.Write(payload)
    return hex.EncodeToString(mac.Sum(nil))
}

// VerifySignature verifies webhook signature
func (s *WebhookService) VerifySignature(payload []byte, signature string) bool {
    expected := s.signPayload(payload)
    return hmac.Equal([]byte(expected), []byte(signature))
}

// calculateBackoff calculates exponential backoff with jitter
func calculateBackoff(attempt int) time.Duration {
    // Exponential: 5s, 10s, 20s, 40s, 80s
    delay := BaseRetryDelay * time.Duration(1<<(attempt-1))

    // Add jitter (±25%)
    jitter := time.Duration(float64(delay) * 0.25 * (rand.Float64()*2 - 1))
    delay = delay + jitter

    if delay > MaxRetryDelay {
        delay = MaxRetryDelay
    }

    return delay
}

// handleServerError schedules retry
func (s *WebhookService) handleServerError(ctx context.Context, job DeliveryJob, attempt *Attempt) error {
    if err := s.recordAttempt(ctx, job, attempt, nil); err != nil {
        return err
    }

    if job.Attempt >= MaxRetries {
        // Max retries reached - send to DLQ
        return s.sendToDLQ(ctx, job)
    }

    // Schedule retry
    delay := calculateBackoff(job.Attempt)
    job.Attempt++

    return s.queue.EnqueueDelayed(ctx, job, delay)
}

// handleClientError handles 4xx errors
func (s *WebhookService) handleClientError(ctx context.Context, job DeliveryJob, attempt *Attempt) error {
    if err := s.recordAttempt(ctx, job, attempt, nil); err != nil {
        return err
    }

    // Track consecutive failures
    failures, err := s.repo.IncrementEndpointFailures(ctx, job.Endpoint.ID)
    if err != nil {
        return err
    }

    // Auto-disable after 100 consecutive failures
    if failures >= 100 {
        return s.disableEndpoint(ctx, job.Endpoint.ID, "Auto-disabled due to repeated failures")
    }

    return nil
}

// disableEndpoint disables a webhook endpoint
func (s *WebhookService) disableEndpoint(ctx context.Context, endpointID, reason string) error {
    return s.repo.UpdateEndpointStatus(ctx, endpointID, EndpointStatusDisabled, reason)
}
```

### 8.4 Webhook Database Schema

```sql
-- Webhook endpoints
CREATE TABLE webhook_endpoints (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id),

    -- Configuration
    url TEXT NOT NULL,
    description TEXT,
    secret VARCHAR(255) NOT NULL, -- For HMAC signing

    -- Event filtering
    event_types JSONB NOT NULL DEFAULT '["*"]', -- ["voice.created", "billing.invoice.paid"]

    -- Status
    status VARCHAR(50) NOT NULL DEFAULT 'active',
    disabled_at TIMESTAMP WITH TIME ZONE,
    disabled_reason TEXT,

    -- Failure tracking
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    last_failure_at TIMESTAMP WITH TIME ZONE,
    last_success_at TIMESTAMP WITH TIME ZONE,

    -- Metadata
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

    -- Security
    ip_allowlist INET[],
    require_tls BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX idx_webhook_endpoints_workspace ON webhook_endpoints(workspace_id);
CREATE INDEX idx_webhook_endpoints_active ON webhook_endpoints(workspace_id, status) WHERE status = 'active';

-- Webhook deliveries
CREATE TABLE webhook_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id VARCHAR(255) NOT NULL,
    endpoint_id UUID NOT NULL REFERENCES webhook_endpoints(id),

    -- Status
    status VARCHAR(50) NOT NULL, -- pending, in_progress, delivered, failed

    -- Attempt tracking
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,

    -- Timing
    scheduled_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    delivered_at TIMESTAMP WITH TIME ZONE,
    next_retry_at TIMESTAMP WITH TIME ZONE,

    -- Response (last attempt)
    http_status INTEGER,
    response_body TEXT,
    response_headers JSONB,
    error_message TEXT,
    duration_ms INTEGER,

    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
) PARTITION BY RANGE (created_at);

-- Monthly partitions
CREATE TABLE webhook_deliveries_2024_01 PARTITION OF webhook_deliveries
    FOR VALUES FROM ('2024-01-01') TO ('2024-02-01');

CREATE INDEX idx_deliveries_endpoint ON webhook_deliveries(endpoint_id, created_at DESC);
CREATE INDEX idx_deliveries_status ON webhook_deliveries(status, next_retry_at) WHERE status IN ('pending', 'failed');
CREATE INDEX idx_deliveries_event ON webhook_deliveries(event_id);

-- Delivery attempts (detailed log)
CREATE TABLE webhook_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    delivery_id UUID NOT NULL REFERENCES webhook_deliveries(id),
    attempt_number INTEGER NOT NULL,

    http_status INTEGER,
    response_body TEXT,
    error_message TEXT,
    duration_ms INTEGER,

    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_attempts_delivery ON webhook_attempts(delivery_id, attempt_number);
```

---

## 9. Feature Flag Integration

### 9.1 Feature Flag Architecture

```mermaid
flowchart TB
    subgraph Sources["Flag Sources"]
        LD[LaunchDarkly]
        DB[(PostgreSQL<br/>Overrides)]
    end

    subgraph ControlPlane["Control Plane"]
        FF[Feature Flag Service]
        CACHE[(Redis Cache)]
    end

    subgraph Consumers["Consumers"]
        API[API Handlers]
        WORKERS[Background Workers]
        WEB[Web Console]
    end

    LD -->|SDK Stream| FF
    DB -->|Overrides| FF
    FF --> CACHE

    CACHE --> API
    CACHE --> WORKERS
    CACHE --> WEB
```

### 9.2 Feature Flag Service

```go
// internal/featureflag/service/flag_service.go

package service

import (
    "context"
    "fmt"
    "time"

    "github.com/launchdarkly/go-server-sdk/v6"
    "github.com/launchdarkly/go-server-sdk/v6/ldcontext"
)

// FeatureFlagService manages feature flags
type FeatureFlagService struct {
    ldClient  *ld.LDClient
    repo      Repository
    cache     Cache
    localFlags map[string]LocalFlag
}

// LocalFlag represents a database-backed flag
type LocalFlag struct {
    Key         string
    Enabled     bool
    Targeting   []FlagTargeting
    DefaultValue interface{}
}

// FlagTargeting defines targeting rules
type FlagTargeting struct {
    Attribute string
    Operator  string // in, not_in, contains, etc.
    Values    []string
    Variation interface{}
}

// Evaluate checks if a feature is enabled for context
func (s *FeatureFlagService) Evaluate(ctx context.Context, key string, context FlagContext) (bool, error) {
    // Check cache first
    cached, err := s.getFromCache(ctx, key, context)
    if err == nil {
        return cached, nil
    }

    // Try LaunchDarkly first
    if s.ldClient != nil && s.ldClient.Initialized() {
        ldCtx := s.buildLDContext(context)
        value, err := s.ldClient.BoolVariation(key, ldCtx, false)
        if err == nil {
            s.setCache(ctx, key, context, value)
            return value, nil
        }
    }

    // Fall back to local flags
    localValue, err := s.evaluateLocalFlag(ctx, key, context)
    if err == nil {
        s.setCache(ctx, key, context, localValue)
        return localValue, nil
    }

    return false, ErrFlagNotFound
}

// EvaluateString evaluates a string variation
func (s *FeatureFlagService) EvaluateString(ctx context.Context, key string, context FlagContext, defaultVal string) (string, error) {
    if s.ldClient != nil && s.ldClient.Initialized() {
        ldCtx := s.buildLDContext(context)
        return s.ldClient.StringVariation(key, ldCtx, defaultVal)
    }
    return defaultVal, nil
}

// EvaluateJSON evaluates a JSON variation
func (s *FeatureFlagService) EvaluateJSON(ctx context.Context, key string, context FlagContext, defaultVal interface{}) (interface{}, error) {
    if s.ldClient != nil && s.ldClient.Initialized() {
        ldCtx := s.buildLDContext(context)
        return s.ldClient.JSONVariation(key, ldCtx, defaultVal)
    }
    return defaultVal, nil
}

// buildLDContext creates LaunchDarkly context
func (s *FeatureFlagService) buildLDContext(ctx FlagContext) ldcontext.Context {
    builder := ldcontext.NewBuilder(ctx.Key)

    if ctx.Kind != "" {
        builder.Kind(ldcontext.Kind(ctx.Kind))
    }

    if ctx.WorkspaceID != "" {
        builder.SetString("workspace", ctx.WorkspaceID)
    }

    if ctx.OrganizationID != "" {
        builder.SetString("organization", ctx.OrganizationID)
    }

    if ctx.Tier != "" {
        builder.SetString("tier", ctx.Tier)
    }

    if ctx.UserID != "" {
        builder.SetString("userId", ctx.UserID)
    }

    // Custom attributes
    for k, v := range ctx.Attributes {
        builder.SetValue(k, ldvalue.CopyArbitraryValue(v))
    }

    return builder.Build()
}

// evaluateLocalFlag evaluates a database-backed flag
func (s *FeatureFlagService) evaluateLocalFlag(ctx context.Context, key string, context FlagContext) (bool, error) {
    flag, err := s.repo.GetFlag(ctx, key)
    if err != nil {
        return false, err
    }

    // Check targeting rules
    for _, targeting := range flag.Targeting {
        if s.matchesTargeting(context, targeting) {
            value, ok := targeting.Variation.(bool)
            return ok && value, nil
        }
    }

    // Return default
    value, ok := flag.DefaultValue.(bool)
    return ok && value, nil
}

// matchesTargeting checks if context matches targeting rule
func (s *FeatureFlagService) matchesTargeting(ctx FlagContext, targeting FlagTargeting) bool {
    var value string

    switch targeting.Attribute {
    case "workspace_id":
        value = ctx.WorkspaceID
    case "organization_id":
        value = ctx.OrganizationID
    case "tier":
        value = ctx.Tier
    case "user_id":
        value = ctx.UserID
    default:
        if v, ok := ctx.Attributes[targeting.Attribute].(string); ok {
            value = v
        }
    }

    switch targeting.Operator {
    case "in":
        return contains(targeting.Values, value)
    case "not_in":
        return !contains(targeting.Values, value)
    case "starts_with":
        for _, prefix := range targeting.Values {
            if len(value) >= len(prefix) && value[:len(prefix)] == prefix {
                return true
            }
        }
        return false
    default:
        return false
    }
}

// SetLocalFlag creates or updates a local flag (for emergency overrides)
func (s *FeatureFlagService) SetLocalFlag(ctx context.Context, flag LocalFlag) error {
    if err := s.repo.SaveFlag(ctx, flag); err != nil {
        return err
    }

    // Invalidate cache
    s.cache.DeletePattern(ctx, fmt.Sprintf("flag:%s:*", flag.Key))

    return nil
}

// FlagContext provides context for flag evaluation
type FlagContext struct {
    Key            string
    Kind           string // user, workspace, organization
    WorkspaceID    string
    OrganizationID string
    Tier           string
    UserID         string
    Attributes     map[string]interface{}
}
```

### 9.3 Feature Flag Database Schema

```sql
-- Local feature flags (for overrides/fallback)
CREATE TABLE feature_flags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key VARCHAR(255) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    description TEXT,

    -- Flag type
    flag_type VARCHAR(50) NOT NULL DEFAULT 'boolean', -- boolean, string, number, json

    -- Default value (JSON for flexibility)
    default_value JSONB NOT NULL,

    -- Status
    enabled BOOLEAN NOT NULL DEFAULT false,

    -- Source tracking
    source VARCHAR(50) NOT NULL DEFAULT 'local', -- local, launchdarkly
    ld_flag_key VARCHAR(255), -- Reference to LaunchDarkly flag

    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    created_by UUID REFERENCES users(id)
);

-- Flag targeting rules
CREATE TABLE feature_flag_targeting (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    flag_id UUID NOT NULL REFERENCES feature_flags(id) ON DELETE CASCADE,

    -- Rule definition
    attribute VARCHAR(255) NOT NULL, -- workspace_id, organization_id, tier, etc.
    operator VARCHAR(50) NOT NULL,   -- in, not_in, contains, starts_with
    values JSONB NOT NULL,           -- Array of values

    -- Variation to serve
    variation JSONB NOT NULL,

    -- Priority (lower = evaluated first)
    priority INTEGER NOT NULL DEFAULT 0,

    enabled BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_flag_targeting_flag ON feature_flag_targeting(flag_id, priority);

-- Flag evaluation audit log
CREATE TABLE feature_flag_evaluations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    flag_key VARCHAR(255) NOT NULL,
    context_key VARCHAR(255) NOT NULL,

    -- Context attributes (anonymized)
    context_hash VARCHAR(64) NOT NULL,
    tier VARCHAR(50),

    -- Result
    value JSONB NOT NULL,
    source VARCHAR(50) NOT NULL, -- launchdarkly, local, default

    evaluated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
) PARTITION BY RANGE (evaluated_at);

-- Only keep 7 days of evaluation logs
CREATE INDEX idx_flag_evaluations_lookup ON feature_flag_evaluations(flag_key, evaluated_at);
```

---

## 10. Database Schema

### 10.1 Complete Schema Overview

```mermaid
erDiagram
    organizations ||--o{ workspaces : has
    organizations ||--o{ subscriptions : has
    organizations ||--|| credit_ledgers : has

    workspaces ||--o{ workspace_memberships : has
    workspaces ||--o{ api_keys : has
    workspaces ||--o{ webhook_endpoints : has

    users ||--o{ workspace_memberships : member_of
    users ||--o{ api_keys : creates
    users ||--o{ workspace_invitations : invites

    api_keys ||--o{ api_key_usage : logs
    webhook_endpoints ||--o{ webhook_deliveries : sends

    organizations {
        uuid id PK
        string name
        string slug
        string workos_org_id
        string stripe_customer_id
        timestamp created_at
    }

    workspaces {
        uuid id PK
        uuid organization_id FK
        string name
        string slug
        jsonb settings
        string status
        timestamp created_at
    }

    users {
        uuid id PK
        string email
        string workos_user_id
        string name
        boolean mfa_enabled
        timestamp created_at
    }

    workspace_memberships {
        uuid id PK
        uuid workspace_id FK
        uuid user_id FK
        string role
        string status
        timestamp joined_at
    }

    api_keys {
        uuid id PK
        uuid workspace_id FK
        string key_hash
        string key_preview
        jsonb scopes
        boolean is_test
        timestamp revoked_at
        timestamp expires_at
    }

    subscriptions {
        uuid id PK
        uuid organization_id FK
        string tier
        string stripe_subscription_id
        integer credit_allowance
        timestamp current_period_start
        timestamp current_period_end
    }

    credit_ledgers {
        uuid id PK
        uuid organization_id FK
        string transaction_type
        integer credits_delta
        integer credits_balance
        string reference_type
        timestamp created_at
    }

    webhook_endpoints {
        uuid id PK
        uuid workspace_id FK
        string url
        jsonb event_types
        string status
        integer consecutive_failures
    }
```

### 10.2 DDL Statements

```sql
-- ============================================
-- Core Tables
-- ============================================

-- Organizations (top-level billing entity)
CREATE TABLE organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Basic info
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(255) NOT NULL UNIQUE,

    -- External IDs
    workos_organization_id VARCHAR(255),
    stripe_customer_id VARCHAR(255),

    -- Settings
    settings JSONB NOT NULL DEFAULT '{}',

    -- Status
    status VARCHAR(50) NOT NULL DEFAULT 'active',
    suspended_at TIMESTAMP WITH TIME ZONE,
    suspension_reason TEXT,

    -- Audit
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_organizations_slug ON organizations(slug);
CREATE INDEX idx_organizations_workos ON organizations(workos_organization_id) WHERE workos_organization_id IS NOT NULL;
CREATE INDEX idx_organizations_stripe ON organizations(stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;

-- Users (identity from WorkOS)
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Identity
    email VARCHAR(255) NOT NULL UNIQUE,
    workos_user_id VARCHAR(255) UNIQUE,

    -- Profile
    first_name VARCHAR(255),
    last_name VARCHAR(255),
    avatar_url TEXT,

    -- Security
    mfa_enabled BOOLEAN NOT NULL DEFAULT false,
    mfa_verified_at TIMESTAMP WITH TIME ZONE,

    -- Status
    status VARCHAR(50) NOT NULL DEFAULT 'active',
    last_login_at TIMESTAMP WITH TIME ZONE,

    -- Audit
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_workos ON users(workos_user_id) WHERE workos_user_id IS NOT NULL;

-- Sessions
CREATE TABLE sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,

    -- Token info
    refresh_token_hash VARCHAR(255) NOT NULL UNIQUE,

    -- Context
    ip_address INET,
    user_agent TEXT,

    -- Status
    revoked_at TIMESTAMP WITH TIME ZONE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,

    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX idx_sessions_user ON sessions(user_id, created_at DESC);
CREATE INDEX idx_sessions_token ON sessions(refresh_token_hash);
CREATE INDEX idx_sessions_active ON sessions(user_id) WHERE revoked_at IS NULL;

-- ============================================
-- Billing Tables
-- ============================================

-- Subscriptions
CREATE TABLE subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id),

    -- Plan
    tier VARCHAR(50) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'active',

    -- Stripe
    stripe_subscription_id VARCHAR(255),
    stripe_price_id VARCHAR(255),

    -- Credits
    credit_allowance INTEGER NOT NULL,
    credit_rollover BOOLEAN NOT NULL DEFAULT false,

    -- Billing period
    current_period_start TIMESTAMP WITH TIME ZONE NOT NULL,
    current_period_end TIMESTAMP WITH TIME ZONE NOT NULL,

    cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
    canceled_at TIMESTAMP WITH TIME ZONE,

    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_subscriptions_stripe ON subscriptions(stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL;

-- Credit Ledger (authoritative source)
CREATE TABLE credit_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id),

    transaction_type VARCHAR(50) NOT NULL, -- purchase, usage, adjustment, bonus, rollover
    credits_delta INTEGER NOT NULL,
    credits_balance INTEGER NOT NULL,

    -- Reference
    reference_type VARCHAR(50), -- stripe_invoice, api_call, manual, system
    reference_id VARCHAR(255),

    -- Metadata
    description TEXT,
    metadata JSONB,

    created_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_credit_ledger_org ON credit_ledger(organization_id, created_at DESC);
CREATE INDEX idx_credit_ledger_reference ON credit_ledger(reference_type, reference_id);

-- ============================================
-- Configuration Tables
-- ============================================

-- System configuration
CREATE TABLE system_config (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key VARCHAR(255) NOT NULL UNIQUE,
    value JSONB NOT NULL,
    description TEXT,
    updated_by UUID REFERENCES users(id),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Rate limit configuration per tier
CREATE TABLE rate_limit_config (
    tier VARCHAR(50) PRIMARY KEY,
    requests_per_minute INTEGER NOT NULL,
    requests_per_hour INTEGER,
    requests_per_day INTEGER,
    burst_limit INTEGER NOT NULL,
    concurrent_limit INTEGER,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Seed data
INSERT INTO rate_limit_config (tier, requests_per_minute, requests_per_hour, requests_per_day, burst_limit) VALUES
    ('free', 20, 100, 500, 5),
    ('starter', 100, 1000, 10000, 20),
    ('growth', 500, 5000, 50000, 50),
    ('pro', 2000, 20000, 200000, 100),
    ('business', 10000, 100000, 1000000, 500),
    ('enterprise', 50000, 500000, NULL, 1000);
```

---

## 11. Error Handling

### 11.1 Standard Error Response Format

```json
{
  "error": {
    "code": "RESOURCE_NOT_FOUND",
    "message": "The requested workspace was not found",
    "details": {
      "resource_type": "workspace",
      "resource_id": "ws_abc123"
    },
    "request_id": "req_abc123def456",
    "documentation_url": "https://docs.sawt.ai/errors/RESOURCE_NOT_FOUND"
  }
}
```

### 11.2 Error Codes Catalog

| Code | HTTP Status | Description | Retryable |
|------|-------------|-------------|-----------|
| **Authentication Errors** |
| `UNAUTHORIZED` | 401 | Missing or invalid authentication | No |
| `INVALID_API_KEY` | 401 | API key is invalid or revoked | No |
| `TOKEN_EXPIRED` | 401 | JWT token has expired | No |
| `SESSION_REVOKED` | 401 | Session has been revoked | No |
| `MFA_REQUIRED` | 403 | Multi-factor authentication required | No |
| **Authorization Errors** |
| `FORBIDDEN` | 403 | Insufficient permissions | No |
| `WORKSPACE_ACCESS_DENIED` | 403 | User cannot access this workspace | No |
| `PLAN_LIMIT_EXCEEDED` | 403 | Feature not available on current plan | No |
| **Resource Errors** |
| `RESOURCE_NOT_FOUND` | 404 | Requested resource does not exist | No |
| `WORKSPACE_NOT_FOUND` | 404 | Workspace not found | No |
| `API_KEY_NOT_FOUND` | 404 | API key not found | No |
| `USER_NOT_FOUND` | 404 | User not found | No |
| **Validation Errors** |
| `INVALID_REQUEST` | 400 | Request validation failed | No |
| `MISSING_FIELD` | 400 | Required field is missing | No |
| `INVALID_FORMAT` | 400 | Field format is invalid | No |
| `INVALID_JSON` | 400 | Request body is not valid JSON | No |
| `VALUE_TOO_LONG` | 400 | Field value exceeds maximum length | No |
| **Rate Limiting Errors** |
| `RATE_LIMIT_EXCEEDED` | 429 | Too many requests | Yes |
| `QUOTA_EXCEEDED` | 429 | Monthly quota exceeded | No |
| `CONCURRENT_LIMIT_EXCEEDED` | 429 | Too many concurrent requests | Yes |
| **Billing Errors** |
| `INSUFFICIENT_CREDITS` | 402 | Not enough credits for request | No |
| `PAYMENT_REQUIRED` | 402 | Payment required to continue | No |
| `SUBSCRIPTION_EXPIRED` | 402 | Subscription has expired | No |
| **Server Errors** |
| `INTERNAL_ERROR` | 500 | Internal server error | Yes |
| `SERVICE_UNAVAILABLE` | 503 | Service temporarily unavailable | Yes |
| `GATEWAY_TIMEOUT` | 504 | Upstream service timeout | Yes |
| **Webhook Errors** |
| `WEBHOOK_DELIVERY_FAILED` | 422 | Webhook delivery failed | No |
| `WEBHOOK_ENDPOINT_DISABLED` | 422 | Webhook endpoint is disabled | No |
| `INVALID_WEBHOOK_URL` | 400 | Webhook URL is invalid | No |

### 11.3 Error Handling Implementation

```go
// internal/shared/errors/errors.go

package errors

import (
    "fmt"
    "net/http"
)

// ErrorCode represents a standardized error code
type ErrorCode string

const (
    // Authentication
    ErrUnauthorized      ErrorCode = "UNAUTHORIZED"
    ErrInvalidAPIKey     ErrorCode = "INVALID_API_KEY"
    ErrTokenExpired      ErrorCode = "TOKEN_EXPIRED"
    ErrSessionRevoked    ErrorCode = "SESSION_REVOKED"
    ErrMFARequired       ErrorCode = "MFA_REQUIRED"

    // Authorization
    ErrForbidden             ErrorCode = "FORBIDDEN"
    ErrWorkspaceAccessDenied ErrorCode = "WORKSPACE_ACCESS_DENIED"
    ErrPlanLimitExceeded     ErrorCode = "PLAN_LIMIT_EXCEEDED"

    // Resources
    ErrResourceNotFound   ErrorCode = "RESOURCE_NOT_FOUND"
    ErrWorkspaceNotFound  ErrorCode = "WORKSPACE_NOT_FOUND"
    ErrAPIKeyNotFound     ErrorCode = "API_KEY_NOT_FOUND"
    ErrUserNotFound       ErrorCode = "USER_NOT_FOUND"

    // Validation
    ErrInvalidRequest ErrorCode = "INVALID_REQUEST"
    ErrMissingField   ErrorCode = "MISSING_FIELD"
    ErrInvalidFormat  ErrorCode = "INVALID_FORMAT"
    ErrInvalidJSON    ErrorCode = "INVALID_JSON"

    // Rate Limiting
    ErrRateLimitExceeded      ErrorCode = "RATE_LIMIT_EXCEEDED"
    ErrQuotaExceeded          ErrorCode = "QUOTA_EXCEEDED"
    ErrConcurrentLimitExceeded ErrorCode = "CONCURRENT_LIMIT_EXCEEDED"

    // Billing
    ErrInsufficientCredits   ErrorCode = "INSUFFICIENT_CREDITS"
    ErrPaymentRequired       ErrorCode = "PAYMENT_REQUIRED"
    ErrSubscriptionExpired   ErrorCode = "SUBSCRIPTION_EXPIRED"

    // Server
    ErrInternalError       ErrorCode = "INTERNAL_ERROR"
    ErrServiceUnavailable  ErrorCode = "SERVICE_UNAVAILABLE"
    ErrGatewayTimeout      ErrorCode = "GATEWAY_TIMEOUT"
)

// AppError represents an application error
type AppError struct {
    Code       ErrorCode
    Message    string
    Details    map[string]interface{}
    StatusCode int
    Cause      error
    Retryable  bool
}

func (e *AppError) Error() string {
    if e.Cause != nil {
        return fmt.Sprintf("%s: %s (caused by: %v)", e.Code, e.Message, e.Cause)
    }
    return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

func (e *AppError) Unwrap() error {
    return e.Cause
}

// Error constructors
func NewUnauthorized(message string) *AppError {
    return &AppError{
        Code:       ErrUnauthorized,
        Message:    message,
        StatusCode: http.StatusUnauthorized,
        Retryable:  false,
    }
}

func NewForbidden(message string) *AppError {
    return &AppError{
        Code:       ErrForbidden,
        Message:    message,
        StatusCode: http.StatusForbidden,
        Retryable:  false,
    }
}

func NewNotFound(resourceType, resourceID string) *AppError {
    return &AppError{
        Code:       ErrResourceNotFound,
        Message:    fmt.Sprintf("%s not found: %s", resourceType, resourceID),
        StatusCode: http.StatusNotFound,
        Retryable:  false,
        Details: map[string]interface{}{
            "resource_type": resourceType,
            "resource_id":   resourceID,
        },
    }
}

func NewValidationError(code ErrorCode, message string, details map[string]interface{}) *AppError {
    return &AppError{
        Code:       code,
        Message:    message,
        StatusCode: http.StatusBadRequest,
        Retryable:  false,
        Details:    details,
    }
}

func NewRateLimitExceeded(retryAfter int) *AppError {
    return &AppError{
        Code:       ErrRateLimitExceeded,
        Message:    fmt.Sprintf("Rate limit exceeded. Retry after %d seconds.", retryAfter),
        StatusCode: http.StatusTooManyRequests,
        Retryable:  true,
        Details: map[string]interface{}{
            "retry_after_seconds": retryAfter,
        },
    }
}

func NewInternalError(cause error) *AppError {
    return &AppError{
        Code:       ErrInternalError,
        Message:    "An internal error occurred",
        StatusCode: http.StatusInternalServerError,
        Cause:      cause,
        Retryable:  true,
    }
}

// ErrorResponse is the JSON response structure
type ErrorResponse struct {
    Error ErrorDetail `json:"error"`
}

type ErrorDetail struct {
    Code             string                 `json:"code"`
    Message          string                 `json:"message"`
    Details          map[string]interface{} `json:"details,omitempty"`
    RequestID        string                 `json:"request_id,omitempty"`
    DocumentationURL string                 `json:"documentation_url,omitempty"`
}

// Gin error handler middleware
func ErrorHandler() gin.HandlerFunc {
    return func(c *gin.Context) {
        c.Next()

        if len(c.Errors) == 0 {
            return
        }

        err := c.Errors.Last().Err

        var appErr *AppError
        if errors.As(err, &appErr) {
            respondWithError(c, appErr)
            return
        }

        // Unknown error
        respondWithError(c, NewInternalError(err))
    }
}

func respondWithError(c *gin.Context, err *AppError) {
    requestID := c.GetString("request_id")

    response := ErrorResponse{
        Error: ErrorDetail{
            Code:             string(err.Code),
            Message:          err.Message,
            Details:          err.Details,
            RequestID:        requestID,
            DocumentationURL: fmt.Sprintf("https://docs.sawt.ai/errors/%s", err.Code),
        },
    }

    if err.Retryable && err.StatusCode == http.StatusTooManyRequests {
        if retryAfter, ok := err.Details["retry_after_seconds"].(int); ok {
            c.Header("Retry-After", strconv.Itoa(retryAfter))
        }
    }

    c.JSON(err.StatusCode, response)
}
```

---

## 12. Health Checks

### 12.1 Health Check Architecture

```mermaid
flowchart TB
    subgraph Probes["Health Probes"]
        LIVENESS[Liveness Probe<br/>/health/live]
        READINESS[Readiness Probe<br/>/health/ready]
        DEEP[Deep Health Check<br/>/health/deep]
    end

    subgraph Checks["Component Checks"]
        HTTP[HTTP Server]
        PG[(PostgreSQL)]
        REDIS[(Redis)]
        KONG[Kong Gateway]
        WORKOS[WorkOS API]
        STRIPE[Stripe API]
    end

    LIVENESS --> HTTP

    READINESS --> HTTP
    READINESS --> PG
    READINESS --> REDIS

    DEEP --> HTTP
    DEEP --> PG
    DEEP --> REDIS
    DEEP --> KONG
    DEEP --> WORKOS
    DEEP --> STRIPE
```

### 12.2 Health Check Implementation

```go
// internal/shared/health/health.go

package health

import (
    "context"
    "database/sql"
    "fmt"
    "net/http"
    "time"

    "github.com/gin-gonic/gin"
    "github.com/redis/go-redis/v9"
)

// HealthChecker performs health checks
type HealthChecker struct {
    db         *sql.DB
    redis      *redis.Client
    httpClient *http.Client
    checks     map[string]CheckFunc
}

// CheckFunc is a health check function
type CheckFunc func(ctx context.Context) CheckResult

// CheckResult represents a health check result
type CheckResult struct {
    Name      string        `json:"name"`
    Status    Status        `json:"status"`
    Latency   time.Duration `json:"latency_ms"`
    Error     string        `json:"error,omitempty"`
    Timestamp time.Time     `json:"timestamp"`
}

// Status represents health status
type Status string

const (
    StatusHealthy   Status = "healthy"
    StatusDegraded  Status = "degraded"
    StatusUnhealthy Status = "unhealthy"
)

// HealthResponse represents the overall health response
type HealthResponse struct {
    Status    Status        `json:"status"`
    Version   string        `json:"version"`
    Timestamp time.Time     `json:"timestamp"`
    Checks    []CheckResult `json:"checks"`
}

// NewHealthChecker creates a new health checker
func NewHealthChecker(db *sql.DB, redis *redis.Client) *HealthChecker {
    hc := &HealthChecker{
        db:    db,
        redis: redis,
        httpClient: &http.Client{
            Timeout: 5 * time.Second,
        },
        checks: make(map[string]CheckFunc),
    }

    // Register default checks
    hc.RegisterCheck("database", hc.checkDatabase)
    hc.RegisterCheck("redis", hc.checkRedis)

    return hc
}

// RegisterCheck registers a custom health check
func (hc *HealthChecker) RegisterCheck(name string, fn CheckFunc) {
    hc.checks[name] = fn
}

// LivenessCheck returns liveness status
func (hc *HealthChecker) LivenessCheck(ctx context.Context) HealthResponse {
    // Liveness: is the process running?
    return HealthResponse{
        Status:    StatusHealthy,
        Version:   getVersion(),
        Timestamp: time.Now(),
        Checks: []CheckResult{
            {
                Name:      "process",
                Status:    StatusHealthy,
                Timestamp: time.Now(),
            },
        },
    }
}

// ReadinessCheck returns readiness status
func (hc *HealthChecker) ReadinessCheck(ctx context.Context) HealthResponse {
    // Readiness: can we serve traffic?
    checks := []CheckResult{
        hc.checkDatabase(ctx),
        hc.checkRedis(ctx),
    }

    status := StatusHealthy
    for _, check := range checks {
        if check.Status != StatusHealthy {
            status = StatusUnhealthy
            break
        }
    }

    return HealthResponse{
        Status:    status,
        Version:   getVersion(),
        Timestamp: time.Now(),
        Checks:    checks,
    }
}

// DeepCheck performs comprehensive health check
func (hc *HealthChecker) DeepCheck(ctx context.Context) HealthResponse {
    checks := make([]CheckResult, 0, len(hc.checks))

    for name, fn := range hc.checks {
        result := fn(ctx)
        result.Name = name
        checks = append(checks, result)
    }

    // Determine overall status
    status := StatusHealthy
    for _, check := range checks {
        if check.Status == StatusUnhealthy {
            status = StatusUnhealthy
            break
        } else if check.Status == StatusDegraded {
            status = StatusDegraded
        }
    }

    return HealthResponse{
        Status:    status,
        Version:   getVersion(),
        Timestamp: time.Now(),
        Checks:    checks,
    }
}

// checkDatabase checks PostgreSQL connectivity
func (hc *HealthChecker) checkDatabase(ctx context.Context) CheckResult {
    start := time.Now()
    result := CheckResult{
        Name:      "database",
        Timestamp: time.Now(),
    }

    ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
    defer cancel()

    if err := hc.db.PingContext(ctx); err != nil {
        result.Status = StatusUnhealthy
        result.Error = err.Error()
        return result
    }

    result.Status = StatusHealthy
    result.Latency = time.Since(start)
    return result
}

// checkRedis checks Redis connectivity
func (hc *HealthChecker) checkRedis(ctx context.Context) CheckResult {
    start := time.Now()
    result := CheckResult{
        Name:      "redis",
        Timestamp: time.Now(),
    }

    ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
    defer cancel()

    if err := hc.redis.Ping(ctx).Err(); err != nil {
        result.Status = StatusUnhealthy
        result.Error = err.Error()
        return result
    }

    result.Status = StatusHealthy
    result.Latency = time.Since(start)
    return result
}

// checkExternalService checks an external HTTP service
func (hc *HealthChecker) checkExternalService(ctx context.Context, name, url string) CheckResult {
    start := time.Now()
    result := CheckResult{
        Name:      name,
        Timestamp: time.Now(),
    }

    ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
    defer cancel()

    req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
    if err != nil {
        result.Status = StatusUnhealthy
        result.Error = err.Error()
        return result
    }

    resp, err := hc.httpClient.Do(req)
    if err != nil {
        result.Status = StatusDegraded
        result.Error = err.Error()
        return result
    }
    defer resp.Body.Close()

    if resp.StatusCode >= 500 {
        result.Status = StatusDegraded
        result.Error = fmt.Sprintf("HTTP %d", resp.StatusCode)
        return result
    }

    result.Status = StatusHealthy
    result.Latency = time.Since(start)
    return result
}

// Gin handlers
func (hc *HealthChecker) RegisterRoutes(r *gin.Engine) {
    health := r.Group("/health")
    {
        health.GET("/live", hc.handleLiveness)
        health.GET("/ready", hc.handleReadiness)
        health.GET("/deep", hc.handleDeep)
    }
}

func (hc *HealthChecker) handleLiveness(c *gin.Context) {
    result := hc.LivenessCheck(c.Request.Context())
    c.JSON(http.StatusOK, result)
}

func (hc *HealthChecker) handleReadiness(c *gin.Context) {
    result := hc.ReadinessCheck(c.Request.Context())

    status := http.StatusOK
    if result.Status != StatusHealthy {
        status = http.StatusServiceUnavailable
    }

    c.JSON(status, result)
}

func (hc *HealthChecker) handleDeep(c *gin.Context) {
    result := hc.DeepCheck(c.Request.Context())

    status := http.StatusOK
    if result.Status == StatusUnhealthy {
        status = http.StatusServiceUnavailable
    } else if result.Status == StatusDegraded {
        status = http.StatusOK // Still serving traffic
    }

    c.JSON(status, result)
}

func getVersion() string {
    // Read from build info or environment
    return "1.0.0"
}
```

### 12.3 Kubernetes Probe Configuration

```yaml
# kubernetes/health-probes.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: control-plane
spec:
  template:
    spec:
      containers:
        - name: api
          image: sawt/control-plane:latest
          ports:
            - containerPort: 8080

          # Liveness probe - restart if process is stuck
          livenessProbe:
            httpGet:
              path: /health/live
              port: 8080
            initialDelaySeconds: 10
            periodSeconds: 10
            timeoutSeconds: 5
            failureThreshold: 3

          # Readiness probe - remove from service if not ready
          readinessProbe:
            httpGet:
              path: /health/ready
              port: 8080
            initialDelaySeconds: 5
            periodSeconds: 5
            timeoutSeconds: 3
            failureThreshold: 2

          # Startup probe - allow time for initial startup
          startupProbe:
            httpGet:
              path: /health/ready
              port: 8080
            initialDelaySeconds: 5
            periodSeconds: 5
            failureThreshold: 12  # 60 seconds max startup time

          resources:
            requests:
              memory: "256Mi"
              cpu: "250m"
            limits:
              memory: "512Mi"
              cpu: "500m"
```

---

## Appendix A: Cross-Reference to ADRs

| LLD Section | ADR Reference | Relevance |
|-------------|---------------|-----------|
| Module Architecture | ADR-010 | Modular Monolith pattern |
| API Gateway Configuration | ADR-002 | Kong Gateway selection |
| Authentication Flow | ADR-009 | WorkOS for identity/SSO |
| Billing Integration | ADR-007 | Stripe + custom metering |
| Rate Limiting | ADR-007 | Credit-based enforcement |
| Database Strategy | ADR-004 | PostgreSQL + Redis + DynamoDB |

---

## Appendix B: Glossary

| Term | Definition |
|------|------------|
| **Control Plane** | Centralized management service for platform operations |
| **Modular Monolith** | Single deployable unit with internal module boundaries |
| **API Key** | Long-lived credential for programmatic API access |
| **Workspace** | Organizational unit for resource isolation |
| **HMAC** | Hash-based Message Authentication Code for webhook signing |
| **DLQ** | Dead Letter Queue for failed message processing |
| **RBAC** | Role-Based Access Control |
| **SSO** | Single Sign-On |
| **SAML** | Security Assertion Markup Language |
| **SCIM** | System for Cross-domain Identity Management |

---

*Document Version: 1.0*
*Last Updated: 2026-03-11*
