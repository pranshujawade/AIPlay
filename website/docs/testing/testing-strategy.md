---
sidebar_position: 1
title: "Testing Strategy"
---

# Testing Strategy — Sawt AI Arabic Voice Platform

**Version:** 1.0  
**Last Updated:** 2026-03-12  
**Owner:** Engineering Lead / QA Lead  
**Scope:** All services across Platform API, Audio Services, Agent Engine, Meeting Service, and Web Console

---

## Table of Contents

1. [Philosophy & Principles](#1-philosophy--principles)
2. [Testing Pyramid](#2-testing-pyramid)
3. [Unit Testing](#3-unit-testing)
4. [Integration Testing](#4-integration-testing)
5. [API Contract Testing](#5-api-contract-testing)
6. [End-to-End Testing](#6-end-to-end-testing)
7. [Load Testing](#7-load-testing)
8. [Chaos Testing](#8-chaos-testing)
9. [Security Testing](#9-security-testing)
10. [Arabic-Specific Testing](#10-arabic-specific-testing)
11. [SDK Testing](#11-sdk-testing)
12. [Agent Testing](#12-agent-testing)
13. [CI/CD Integration](#13-cicd-integration)
14. [Test Environments](#14-test-environments)
15. [Flaky Test Management](#15-flaky-test-management)

---

## 1. Philosophy & Principles

Sawt AI's testing philosophy is built on four pillars:

- **Confidence over coverage**: Tests should give engineers confidence to ship. A 95% coverage number that doesn't catch regressions is worthless.
- **Fast feedback loops**: Unit and integration tests must run in under 5 minutes on every push. E2E and load tests run on PRs and scheduled.
- **Arabic-first quality**: Every test suite includes Arabic-specific cases. RTL, diacritics, and dialect correctness are first-class citizens.
- **Production parity**: Test environments mirror production configuration (same model versions, same queue depths, same infra shapes) so test results are predictive.

### Non-Negotiable Test Gates

| Gate | When | Required Passage |
|------|------|-----------------|
| Unit tests | Every commit | 100% pass, coverage ≥ 80% |
| Integration tests | Every PR | 100% pass |
| Contract tests | Every PR | 100% pass — no breaking changes |
| E2E smoke suite | Every merge to `main` | 100% pass |
| Load tests | Every release candidate | All SLIs met |
| Security scans | Every PR + weekly | No critical/high CVEs |

---

## 2. Testing Pyramid

```
                    ┌─────────────┐
                    │    E2E      │  10%
                    │  (Playwright│
                    │   + API)    │
                  ┌─┴─────────────┴─┐
                  │  Integration     │  20%
                  │  (Service-to-    │
                  │   Service, DB,   │
                  │   Redis, S3)     │
                ┌─┴──────────────────┴─┐
                │     Unit Tests        │  70%
                │  (pytest / go test /  │
                │   Vitest)             │
                └───────────────────────┘

   PLUS (Horizontal layers across all tiers):
   ┌──────────────────────────────────────────────────┐
   │  Contract Tests  │  Load Tests  │  Chaos Tests   │
   │  (OpenAPI spec)  │  (k6)        │  (Litmus)      │
   ├──────────────────┴──────────────┴────────────────┤
   │           Security Tests (OWASP ZAP, Snyk)       │
   └──────────────────────────────────────────────────┘
```

| Layer | Target % | Tooling | Run Frequency |
|-------|----------|---------|---------------|
| Unit | 70% | pytest, go test, Vitest | Every commit |
| Integration | 20% | pytest, testcontainers, go test | Every PR |
| E2E | 10% | Playwright, custom audio scripts | Merge to main, nightly |
| Contract | — | Schemathesis, OpenAPI-diff | Every PR |
| Load | — | k6, Grafana | Release candidate, weekly |
| Chaos | — | Litmus Chaos on EKS | Weekly, pre-release |
| Security | — | OWASP ZAP, Snyk, Trivy | Every PR, weekly |

---

## 3. Unit Testing

### 3.1 Python Services (pytest)

All Python services (Platform API, TTS Service, STT Service) use **pytest** as the primary test runner.

```toml
# pyproject.toml — shared test config
[tool.pytest.ini_options]
testpaths = ["tests/unit"]
asyncio_mode = "auto"
addopts = [
    "--cov=app",
    "--cov-report=xml",
    "--cov-fail-under=80",
    "-x",          # stop on first failure
    "--tb=short",
]
```

**Coverage Targets:**

| Module | Minimum Coverage |
|--------|-----------------|
| Business logic / domain layer | 90% |
| API route handlers | 85% |
| Database access layer | 80% |
| Utility helpers | 80% |
| Model inference wrappers | 75% |

**Mocking Strategy:**

- External HTTP calls (WorkOS, Stripe, AWS services): `respx` (async-native httpx mock)
- AWS SDK (boto3, aiobotocore): `moto` library with in-memory S3, DynamoDB, SQS
- Redis: `fakeredis` with aioredis compatibility layer
- Model inference (VLLM, Whisper): `unittest.mock.AsyncMock` with pre-recorded response fixtures
- Time-dependent code: `freezegun`

```python
# Example: Mocking VLLM inference in TTS unit test
@pytest.fixture
def mock_tts_engine(monkeypatch):
    async def fake_synthesize(text: str, voice_id: str, **kwargs):
        return AudioChunk(
            data=b"\x00" * 1024,  # silent audio
            sample_rate=22050,
            format="pcm_s16le"
        )
    monkeypatch.setattr("app.services.tts.engine.synthesize", fake_synthesize)
```

### 3.2 Go Services (go test)

Agent Engine and Meeting Service use Go's built-in test framework.

```makefile
# Makefile test targets
test-unit:
    go test ./... -short -race -cover -coverprofile=coverage.out
    go tool cover -func=coverage.out | grep total

test-unit-verbose:
    go test ./... -short -race -v -cover
```

**Conventions:**
- Table-driven tests for all logic functions
- `testify/assert` and `testify/require` for assertions
- `gomock` for interface mocking (generated via `mockgen`)
- `uber-go/goleak` to detect goroutine leaks in tests

### 3.3 TypeScript Services (Vitest)

Web Console and SDK packages use **Vitest** for its native ESM support and Vite integration.

```typescript
// vitest.config.ts
export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',        // for React component tests
    setupFiles: ['./tests/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      thresholds: { lines: 80, branches: 75 },
    },
  },
});
```

**React Component Testing:**
- `@testing-library/react` for component unit tests
- `msw` (Mock Service Worker) to intercept API calls in component tests
- RTL-specific: custom `render` wrapper that sets `dir="rtl"` for Arabic layout tests

---

## 4. Integration Testing

### 4.1 Service-to-Service Tests

Integration tests verify that individual services interact correctly with their real dependencies (database, cache, queue) using ephemeral containerized instances.

**Tooling:** `testcontainers-python` / `testcontainers-go`

```python
# Example: TTS Service integration test with real Redis and S3
@pytest.fixture(scope="session")
async def redis_container():
    with RedisContainer("redis:7-alpine") as redis:
        yield redis.get_connection_url()

@pytest.fixture(scope="session")
async def s3_container():
    with LocalStackContainer("localstack/localstack:3") as ls:
        ls.with_services("s3")
        yield ls.get_url()

async def test_tts_job_queued_and_retrieved(redis_container, s3_container):
    # Real Redis, real localstack S3 — no mocks
    job_id = await tts_service.submit_job(text="مرحباً بالعالم", voice_id="voice_ara_001")
    result = await tts_service.poll_result(job_id, timeout=10)
    assert result.status == "completed"
    assert result.audio_url.startswith("s3://")
```

### 4.2 Database Integration Tests

- **DynamoDB**: LocalStack container. Tests cover: PutItem, GetItem, Query by GSI, conditional writes, TTL expiry simulation.
- **PostgreSQL (Billing)**: `testcontainers` PostgreSQL image. Migrations applied via Alembic before each test session.
- **Redis**: Fakeredis for unit tests; real Redis container for integration tests covering pub/sub and stream operations.

### 4.3 Message Queue Tests

- SQS and SNS via LocalStack
- Test scenarios: message deduplication, dead-letter queue routing, message visibility timeout, large message (S3 pointer) handling

### 4.4 Audio Pipeline Integration

- Full pipeline: text input → TTS model → audio bytes → S3 upload → CDN URL
- Uses recorded golden audio fixtures to validate SSML rendering fidelity
- Arabic diacritics (tashkeel) processing verified end-to-end

---

## 5. API Contract Testing

### 5.1 OpenAPI Contract Enforcement

Every service exposes an OpenAPI 3.1 spec. Contract tests are auto-generated and run against every PR.

**Tooling:** `Schemathesis` (property-based API testing from OpenAPI spec)

```yaml
# .github/workflows/contract-tests.yml (excerpt)
- name: Run Schemathesis contract tests
  run: |
    schemathesis run \
      --checks all \
      --stateful=links \
      --base-url http://localhost:8000 \
      docs/openapi/platform-api.yaml
```

Schemathesis automatically:
- Generates test cases for every endpoint/method combination
- Validates response schemas against spec
- Tests edge cases: empty strings, Unicode, null values, boundary integers
- Follows `links` to test stateful workflows (create → read → delete)

### 5.2 Breaking Change Detection

`openapi-diff` runs on every PR to catch breaking changes:

```bash
openapi-diff \
  --old origin/main:docs/openapi/platform-api.yaml \
  --new HEAD:docs/openapi/platform-api.yaml \
  --fail-on-incompatible
```

Breaking changes blocked: removed endpoints, removed required request fields, changed response field types, removed enum values.

### 5.3 SDK Compatibility

Generated SDKs (Python, TypeScript, Go) include a test suite that runs against the staging API before any SDK release. SDK contract tests verify that the generated client correctly handles all documented API scenarios including paginated responses, streaming audio, and error formats.

---

## 6. End-to-End Testing

### 6.1 Web Console E2E (Playwright)

```typescript
// tests/e2e/tts-playground.spec.ts
test('Arabic TTS full flow', async ({ page }) => {
  await page.goto('/login');
  await page.fill('[name=email]', 'e2e-test@sawt.ai');
  await page.fill('[name=password]', process.env.E2E_PASSWORD!);
  await page.click('[type=submit]');

  // Navigate to TTS playground
  await page.goto('/playground/tts');
  await page.fill('[data-testid=tts-input]', 'مرحباً، كيف حالك اليوم؟');
  await page.selectOption('[data-testid=voice-select]', 'voice_ara_layla');
  await page.click('[data-testid=synthesize-btn]');

  // Wait for audio player to appear
  await page.waitForSelector('[data-testid=audio-player]', { timeout: 10_000 });
  const audioSrc = await page.getAttribute('[data-testid=audio-player] audio', 'src');
  expect(audioSrc).toMatch(/^https:\/\/cdn\.sawt\.ai/);
});
```

**E2E Test Suites:**

| Suite | Scope | Duration |
|-------|-------|----------|
| Auth flows | Login, logout, OAuth, 2FA | ~2 min |
| TTS Playground | Text input, voice selection, playback | ~3 min |
| Voice Management | Upload, clone, manage voices | ~4 min |
| API Key Management | Create, rotate, delete keys | ~2 min |
| Usage & Billing | Dashboard, invoices, plan upgrade | ~3 min |
| Arabic RTL | All pages render correctly RTL | ~5 min |

### 6.2 Full API Flow E2E Tests

End-to-end API flow tests (not browser — pure API calls) validate the complete journey:

```
auth (JWT) → TTS synthesis → poll job → download audio
           → metering event recorded → usage updated in billing
           → rate limit respected → webhook fired (if configured)
```

```python
async def test_full_tts_billing_flow(e2e_client: SawtClient):
    # 1. Authenticate
    token = await e2e_client.auth.get_token(api_key=E2E_API_KEY)

    # 2. Synthesize (deduct characters from quota)
    job = await e2e_client.tts.synthesize(
        text="أهلاً وسهلاً بكم في منصة صوت",
        voice_id="voice_ara_omar",
    )
    assert job.status == "completed"
    assert len(job.audio_url) > 0

    # 3. Verify metering was recorded
    usage = await e2e_client.usage.get_current()
    assert usage.tts_characters_used >= 28  # len of text

    # 4. Verify billing ledger entry
    ledger = await e2e_client.billing.get_recent_events(limit=1)
    assert ledger[0].event_type == "tts_synthesis"
    assert ledger[0].quantity == 28
```

---

## 7. Load Testing

### 7.1 Tool: k6

All load tests are written in k6's JavaScript DSL. Tests run from a dedicated k6 operator on the staging EKS cluster, reporting metrics to InfluxDB → Grafana.

### 7.2 Load Scenarios

**Scenario 1: 1000 Concurrent TTS Streams**
```javascript
// k6/tts-concurrent-streams.js
export const options = {
  scenarios: {
    tts_streams: {
      executor: 'constant-vus',
      vus: 1000,
      duration: '5m',
    },
  },
  thresholds: {
    'http_req_duration{endpoint:tts_submit}': ['p(95)<500'],
    'custom_metric_ttfb': ['p(95)<200'],
    'http_req_failed': ['rate<0.001'],  // 99.9% success
  },
};
```

**Scenario 2: 100 Concurrent WebSocket Connections (STT)**
```javascript
export const options = {
  scenarios: {
    stt_websockets: {
      executor: 'constant-vus',
      vus: 100,
      duration: '10m',
    },
  },
  thresholds: {
    'ws_connecting': ['p(95)<300'],
    'ws_msgs_received': ['count>50000'],
    'ws_session_duration': ['p(95)<600000'],  // 10 min sessions
  },
};
```

**Scenario 3: 50 Concurrent Agent Conversations**
```javascript
export const options = {
  scenarios: {
    agent_convos: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '2m', target: 50 },
        { duration: '8m', target: 50 },
        { duration: '2m', target: 0 },
      ],
    },
  },
  thresholds: {
    'agent_turn_latency': ['p(95)<500'],
    'agent_connection_setup': ['p(95)<1000'],
  },
};
```

**Scenario 4: 10 Concurrent Meeting Rooms**
```javascript
export const options = {
  scenarios: {
    meeting_rooms: {
      executor: 'constant-vus',
      vus: 40,  // 4 participants × 10 rooms
      duration: '30m',
    },
  },
  thresholds: {
    'meeting_join_latency': ['p(95)<300'],
    'meeting_audio_latency': ['p(95)<300'],
  },
};
```

### 7.3 Load Profiles

| Profile | Description | Duration | Purpose |
|---------|-------------|----------|---------|
| **Steady State** | Normal expected load (200 VUs) | 30 min | Baseline / regression |
| **Ramp Up** | 0 → peak over 10 min, hold 20 min | 30 min | Auto-scaling validation |
| **Spike** | Sudden 10× jump in traffic | 5 min burst | Resilience validation |
| **Endurance** | 70% peak for 24 hours | 24 hours | Memory leaks, drift |

### 7.4 Performance Regression Detection

A dedicated CI step compares load test results against stored baseline metrics. If any key metric degrades by >10% from baseline, the release is blocked and an alert fires to the #performance Slack channel.

---

## 8. Chaos Testing

### 8.1 Tooling: Litmus Chaos on EKS

Chaos experiments are defined as `ChaosEngine` CRDs and run weekly (Sunday 02:00 UTC) and before every major release.

### 8.2 Chaos Scenarios

**Scenario 1: GPU Node Failure**
```yaml
apiVersion: litmuschaos.io/v1alpha1
kind: ChaosEngine
metadata:
  name: gpu-node-failure
spec:
  engineState: active
  experiments:
    - name: node-drain
      spec:
        components:
          nodeSelector:
            nvidia.com/gpu: "true"
        duration: 300  # 5 min
```
*Expected outcome*: Inference requests routed to remaining GPU nodes; no data loss; recovery within 2 minutes.

**Scenario 2: Model Pod Crash Loop**
```yaml
- name: pod-delete
  spec:
    targetSelector:
      labels:
        app: tts-inference
    count: 2  # kill 2 of 3 replicas
```
*Expected outcome*: TTS requests queued (not dropped); pods rescheduled; queue drains within 5 minutes.

**Scenario 3: Database Failover**
- Terminate DynamoDB Global Table primary region endpoint simulation
- Verify failover to replica region within 30 seconds
- Verify no write loss using idempotency keys

**Scenario 4: Queue Backlog Injection**
- Inject 50,000 synthetic TTS jobs into SQS queue
- Verify auto-scaling triggers for inference pods
- Verify fair queuing across tenant tiers (enterprise jobs prioritized)
- Verify DLQ routing for jobs exceeding retry limit

**Scenario 5: Network Partition**
- Block network between Agent Engine pods and Redis
- Verify agents degrade gracefully (local fallback state)
- Verify reconnection and state reconciliation upon restoration

### 8.3 Chaos Test Acceptance Criteria

| Scenario | Max Acceptable Downtime | Max Acceptable Data Loss |
|----------|------------------------|--------------------------|
| GPU node failure | 120 seconds | Zero |
| Model pod crash | 60 seconds (queueing) | Zero |
| Database failover | 30 seconds | Zero (idempotency) |
| Queue backlog | No downtime | Zero |
| Network partition | Degraded, not down | Zero |

---

## 9. Security Testing

### 9.1 OWASP ZAP Automated Scans

ZAP Active Scan runs on staging after every deployment to `main`:

```yaml
- name: OWASP ZAP API Scan
  uses: zaproxy/action-api-scan@v0.7.0
  with:
    target: 'https://api-staging.sawt.ai'
    rules_file_name: '.zap/rules.tsv'
    openapi_spec: 'docs/openapi/platform-api.yaml'
    fail_action: true  # fail CI on medium+ findings
```

Rules enforced: SQL injection, XSS, CSRF, insecure headers, exposed sensitive data, JWT misconfiguration.

### 9.2 Snyk Dependency Scanning

```yaml
- name: Snyk Scan
  uses: snyk/actions/python@master
  with:
    args: --severity-threshold=high --fail-on=all
  env:
    SNYK_TOKEN: ${{ secrets.SNYK_TOKEN }}
```

Runs on every PR for all package ecosystems (pip, npm, Go modules). Snyk monitor runs weekly to catch new CVEs in unchanged code.

### 9.3 Trivy Container Scanning

```yaml
- name: Trivy scan
  uses: aquasecurity/trivy-action@master
  with:
    image-ref: '${{ env.ECR_REGISTRY }}/tts-service:${{ env.IMAGE_TAG }}'
    format: 'sarif'
    severity: 'CRITICAL,HIGH'
    exit-code: '1'
```

Every Docker image is scanned before being pushed to ECR. Images with CRITICAL CVEs are rejected.

### 9.4 Quarterly Penetration Testing

External penetration testing conducted quarterly by a certified firm (CREST/OSCP certified). Scope: API endpoints, authentication flows, tenant isolation, WebSocket security, voice data exfiltration paths.

### 9.5 Authentication & Authorization Tests

Dedicated test suite for auth/authz correctness:
- Tenant isolation: Tenant A cannot access Tenant B's voices, jobs, or API keys
- Rate limiting: Exceeding rate limit returns 429, not 500
- JWT expiry: Expired tokens rejected correctly
- Scope enforcement: Read-only API keys cannot write

---

## 10. Arabic-Specific Testing

### 10.1 RTL Rendering Tests (Visual Regression)

**Tooling:** Percy (BrowserStack) for visual regression, integrated with Playwright.

All web console pages are snapshot-tested in both LTR (English) and RTL (Arabic) modes. Any visual diff > 0.1% triggers a review gate.

```typescript
// tests/visual/rtl-snapshots.spec.ts
test.describe('RTL Visual Regression', () => {
  const rtlPages = [
    '/dashboard',
    '/playground/tts',
    '/voices',
    '/api-keys',
    '/settings',
    '/billing',
  ];

  for (const page of rtlPages) {
    test(`${page} renders correctly in RTL`, async ({ page: pw }) => {
      await pw.goto(`https://app-staging.sawt.ai${page}`);
      await pw.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
      await percySnapshot(pw, `RTL: ${page}`);
    });
  }
});
```

### 10.2 Arabic Text Processing Edge Cases

```python
# tests/unit/test_arabic_text_processing.py

EDGE_CASES = [
    # Diacritics (Tashkeel)
    ("مَرْحَبًا بِكُمْ", "full_tashkeel", expected_phoneme_count=12),
    # Mixed Arabic-English (code-switching)
    ("استخدم API صوت للحصول على نتائج أفضل", "mixed_ar_en", ...),
    # Arabizi (Latin-script Arabic)
    ("mar7aba kif 7alak", "arabizi", expected_lang="ar"),
    # Numbers in Arabic context
    ("لدي ٣ تفاحات و5 برتقالات", "arabic_numerals", ...),
    # Long text (>500 chars) - chunking behavior
    (LOREM_ARABIC * 10, "chunking", expected_chunks=3),
    # Empty string
    ("", "empty", expected_error="INVALID_TEXT"),
    # Only whitespace
    ("   \t\n  ", "whitespace_only", expected_error="INVALID_TEXT"),
    # Right-to-left mark characters
    ("\u200f\u200eمرحبا\u200f", "rtl_marks", ...),
    # Arabic tatweel (kashida) elongation
    ("مرحـبـا", "kashida", ...),
]

@pytest.mark.parametrize("text,case_name,expected", EDGE_CASES)
async def test_arabic_text_edge_case(text, case_name, expected):
    result = await process_arabic_text(text)
    # Validate against expected output for each case
```

### 10.3 Dialect Coverage Matrix

TTS and STT quality is validated across all supported Arabic dialects using a golden dataset of 500 sentences per dialect.

| Dialect | Code | TTS WER Target | STT WER Target | Test Sentences |
|---------|------|---------------|----------------|----------------|
| Modern Standard Arabic | ar-MSA | N/A (<5% MOS drop) | <10% | 500 |
| Gulf Arabic | ar-XG | N/A | <15% | 500 |
| Egyptian Arabic | ar-EG | N/A | <12% | 500 |
| Levantine Arabic | ar-LEV | N/A | <15% | 500 |
| Moroccan Darija | ar-MA | N/A | <20% | 300 |

Automated dialect quality tests run nightly against the staging model endpoints. Regressions >2% WER delta trigger an alert and block model promotion.

### 10.4 Voice Quality Metrics

Arabic TTS quality is validated using:
- **MOS (Mean Opinion Score)**: Automated MOS estimation using UTMOS model. Target: >3.8 for standard voices, >4.0 for premium.
- **Phoneme accuracy**: Forced-alignment validation against expected phoneme sequences.
- **Prosody**: Pitch and duration patterns validated against native speaker reference.

---

## 11. SDK Testing

### 11.1 Generated SDK Test Suites

All SDK clients (Python, TypeScript, Go) are generated from the OpenAPI spec via `openapi-generator`. Each generated SDK includes:
- Auto-generated model serialization/deserialization tests
- Mock server tests (using Prism)
- Real integration tests against staging API

### 11.2 Multi-Language Test Matrix

```yaml
# .github/workflows/sdk-tests.yml
matrix:
  sdk: [python, typescript, go]
  env: [staging]
  steps:
    - Restore generated SDK
    - Install dependencies
    - Run unit tests (mocked)
    - Run integration tests (against staging)
    - Publish coverage report
```

### 11.3 SDK Regression Tests

Before each SDK version release:
1. Run full SDK test suite against staging
2. Run backwards-compatibility tests (old SDK version against new API)
3. Publish SDK only if all tests pass and no breaking changes detected

---

## 12. Agent Testing

### 12.1 Conversation Simulation Framework

The Agent Engine includes a conversation simulation harness that can replay scripted multi-turn conversations and assert on agent behavior.

```python
# tests/agent/test_customer_service_agent.py

CONVERSATION_SCRIPT = [
    {"role": "user", "text": "أريد معرفة رصيد حسابي"},
    {"role": "agent", "assert_contains": ["رصيدك", "دينار"]},
    {"role": "user", "text": "هل يمكنني الترقية إلى الخطة المتميزة؟"},
    {"role": "agent", "assert_intent": "upsell_premium", "assert_not_contains": ["لا أعرف"]},
]

async def test_customer_service_conversation():
    agent = await create_test_agent(config=CUSTOMER_SERVICE_CONFIG)
    for turn in CONVERSATION_SCRIPT:
        response = await agent.process(turn["text"])
        if "assert_contains" in turn:
            for phrase in turn["assert_contains"]:
                assert phrase in response.text
```

### 12.2 Guardrail Effectiveness Testing

A dedicated red-team test suite attempts to bypass agent guardrails:
- Prompt injection attempts
- Jailbreak attempts (Arabic and English)
- Topic boundary violations
- PII extraction attempts

All guardrail tests must pass with 0 bypasses before any agent configuration change is deployed.

### 12.3 Agent Regression Testing

Agent behavior is version-controlled. Any change to system prompts, tool configurations, or model parameters triggers a full regression suite:
- 200 scripted conversation scenarios
- Output diffed against golden responses
- Significant divergence (>20% different) triggers human review

---

## 13. CI/CD Integration

### 13.1 GitHub Actions Pipeline

```
Push / PR
    │
    ├── Lint + Type Check (parallel, 2 min)
    ├── Unit Tests (parallel per service, 5 min)
    ├── Integration Tests (parallel per service, 10 min)
    ├── Contract Tests (5 min)
    ├── Security Scans: Snyk + Trivy (parallel, 5 min)
    │
    ▼  [All above must pass]
    │
    └── (on PR merge to main)
        ├── Build + Push Docker images
        ├── Deploy to staging
        ├── E2E Smoke Tests (10 min)
        └── Contract tests against staging
```

### 13.2 Test Parallelization

- Unit tests run in parallel across services (matrix strategy)
- Integration tests run in parallel with isolated container namespaces
- Playwright E2E runs with 4 parallel workers
- k6 load tests run from dedicated EKS load test namespace

### 13.3 Test Result Reporting

All test results published to:
- GitHub PR checks (pass/fail, coverage delta)
- Datadog CI Visibility (test analytics, flaky test detection)
- Slack `#ci-alerts` channel for failures on `main`

---

## 14. Test Environments

| Environment | Purpose | Data | Reset Frequency |
|-------------|---------|------|-----------------|
| **local** | Developer testing | Seeded fixtures | On demand |
| **ci** | Automated tests | Ephemeral containers | Per run |
| **staging** | E2E, contract, load | Anonymized prod clone | Weekly refresh |
| **perf** | Load / chaos testing | Synthetic scale data | Per test run |
| **prod** | Canary monitoring | Live | Never reset |

---

## 15. Flaky Test Management

Flaky tests erode trust. Sawt AI enforces a zero-tolerance policy:

1. **Detection**: Datadog CI Visibility tracks test flakiness rate. Any test failing >5% of runs without code changes is flagged as flaky.
2. **Quarantine**: Flaky tests are automatically quarantined (moved to `flaky/` test suite, excluded from blocking CI).
3. **SLA for Fix**: Flaky tests must be fixed within 5 business days or permanently removed.
4. **Root Cause Analysis**: All flaky tests require a Jira ticket with root cause before they exit quarantine.

Monthly flakiness report reviewed in Engineering All-Hands.
