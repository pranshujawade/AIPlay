---
sidebar_position: 8
title: "Billing & Metering"
---

# Billing & Metering — Low-Level Design

**Document:** `docs/04-lld/billing-and-metering-lld.md`
**Service:** Billing & Metering Service
**Last Updated:** 2026-03-12
**Status:** Approved
**References:** ADR-007 (Stripe), ADR-012 (Temporal)

---

## Table of Contents

1. [Overview](#overview)
2. [Billing Architecture](#billing-architecture)
3. [Credit Ledger Design](#credit-ledger-design)
4. [Metering Pipeline](#metering-pipeline)
5. [Credit Conversion Rates](#credit-conversion-rates)
6. [Subscription Management](#subscription-management)
7. [Overage Handling](#overage-handling)
8. [Invoice Generation](#invoice-generation)
9. [Real-Time Balance Check](#real-time-balance-check)
10. [Database Schema](#database-schema)
11. [Webhook Integration](#webhook-integration)
12. [Credit Reset](#credit-reset)
13. [API Endpoints](#api-endpoints)

---

## 1. Overview

Sawt AI uses a **credit-based billing model** on top of Stripe subscriptions. Credits are the universal unit of consumption across all API products. Subscriptions provision a monthly credit allocation; overages are charged at per-tier rates.

**Baseline:** 1 credit = 1 TTS character synthesized at standard quality.

### Key Design Principles

| Principle | Implementation |
|-----------|----------------|
| Immutable audit trail | Append-only PostgreSQL credit ledger |
| Real-time balance | Redis `DECRBY` with Lua atomicity |
| Reconciliation | Async billing worker re-aligns Redis ↔ PostgreSQL nightly |
| Stripe as source of truth | All subscription state owned by Stripe; mirrored locally |
| Idempotency | All metering events keyed by `idempotency_key` (ULID) |
| No rollover | Credits expire at end of billing cycle |

---

## 2. Billing Architecture

```mermaid
flowchart TD
    subgraph CLIENT["Client / API Consumer"]
        A[API Request]
    end

    subgraph GATEWAY["API Gateway + Rate Limiter"]
        B[Kong Rate Limiter Plugin]
        C{Redis: Balance\nCheck}
    end

    subgraph BILLING_SVC["Billing Service (Node.js)"]
        D[Billing API\nREST + gRPC]
        E[Subscription Manager]
        F[Invoice Generator]
        G[Billing Worker\nasync reconciliation]
    end

    subgraph LEDGER["Credit Ledger"]
        H[(PostgreSQL\ncredit_ledger\nappend-only)]
        I[(Redis\nbalance cache\nTTL=24h)]
    end

    subgraph METERING["Metering Pipeline"]
        J[EventBridge\nmetering.* events]
        K[Lambda: MeteringProcessor]
        L[(DynamoDB\nmetering_events)]
    end

    subgraph STRIPE["Stripe"]
        M[Stripe Subscriptions]
        N[Stripe Invoices]
        O[Stripe Webhooks]
    end

    subgraph NOTIFY["Notifications"]
        P[SES Email\nthreshold alerts]
        Q[SNS Push\nSDK callbacks]
    end

    A --> B
    B --> C
    C -->|balance > 0| B
    C -->|balance ≤ 0| R[429 Insufficient Credits]
    B --> D

    D --> E
    E <--> M
    E --> H
    E --> I
    D --> F
    F <--> N

    D --> J
    J --> K
    K --> L
    K --> I
    K --> G

    G --> H
    G <--> M

    O --> D

    I <--> H
    H --> G

    G --> P & Q

    style CLIENT fill:#e0f2fe,stroke:#0284c7
    style BILLING_SVC fill:#f0fdf4,stroke:#16a34a
    style LEDGER fill:#fef9c3,stroke:#ca8a04
    style METERING fill:#fdf4ff,stroke:#a855f7
    style STRIPE fill:#f0f9ff,stroke:#0369a1
```

---

## 3. Credit Ledger Design

### 3.1 Immutable Append-Only Ledger

The PostgreSQL `credit_ledger` table is the **source of truth** for all credit movements. No row is ever updated or deleted. Balance is derived by summing entries for a subscription period.

```sql
-- Every credit movement creates a new row
INSERT INTO credit_ledger (id, org_id, user_id, entry_type, amount, ...)
VALUES (gen_ulid(), $1, $2, 'debit', -150, ...);
-- Never: UPDATE credit_ledger SET amount = ...
```

**Entry types:**

| type | sign | trigger |
|------|------|---------|
| `allocation` | + | Monthly credit reset / plan purchase |
| `debit` | − | API product consumption (metering event) |
| `refund` | + | Job cancellation partial refund |
| `reservation` | − | Upfront credit hold (dubbing, cloning) |
| `reservation_release` | + | Reservation return on cancellation |
| `overage_charge` | − | Credits purchased beyond plan limit |
| `admin_adjustment` | ± | Manual CS adjustment |
| `trial_grant` | + | Trial period credit grant |

### 3.2 Real-Time Balance in Redis

```
Key pattern:  credits:balance:{orgId}
Type:         String (integer stored as string)
TTL:          86400 seconds (24h, refreshed on write)
Value:        current spendable credit balance (non-negative)
```

**Balance derivation at cache miss:**
```typescript
async function hydrateBalance(orgId: string): Promise<number> {
  const { rows } = await db.query(`
    SELECT COALESCE(SUM(amount), 0) AS balance
    FROM credit_ledger
    WHERE org_id = $1
      AND created_at >= (
        SELECT current_period_start FROM subscriptions WHERE org_id = $1
      )
  `, [orgId]);
  const balance = Math.max(0, parseInt(rows[0].balance, 10));
  await redis.set(`credits:balance:${orgId}`, balance, 'EX', 86400);
  return balance;
}
```

### 3.3 Reconciliation Process

Runs nightly at 02:00 UTC via EventBridge Scheduler → Lambda:

```typescript
async function reconcileBalances() {
  // 1. Fetch all active orgs
  const orgs = await db.query(`SELECT org_id FROM subscriptions WHERE status='active'`);

  for (const { org_id } of orgs.rows) {
    // 2. Compute true balance from PostgreSQL
    const trueBalance = await computeLedgerBalance(org_id);

    // 3. Read cached Redis balance
    const cachedBalance = parseInt(await redis.get(`credits:balance:${org_id}`) ?? '0');

    // 4. Detect drift
    const drift = Math.abs(trueBalance - cachedBalance);
    if (drift > 0) {
      logger.warn({ org_id, trueBalance, cachedBalance, drift }, 'Balance drift detected');
      // 5. Correct Redis
      await redis.set(`credits:balance:${org_id}`, trueBalance, 'EX', 86400);
      // 6. Emit reconciliation event for audit
      await eventBridge.putEvents([{
        EventBusName: 'sawt-billing',
        Source: 'billing.reconciliation',
        DetailType: 'balance.corrected',
        Detail: JSON.stringify({ org_id, trueBalance, cachedBalance, drift })
      }]);
    }
  }
}
```

**Drift thresholds:**
- Drift ≤ 5 credits: auto-correct silently
- Drift 6–100 credits: auto-correct + warn Slack
- Drift > 100 credits: auto-correct + page on-call + open Jira ticket

---

## 4. Metering Pipeline

### 4.1 Sequence Diagram

```mermaid
sequenceDiagram
    participant API as API Service
    participant EB as EventBridge
    participant L as Lambda: MeteringProcessor
    participant DDB as DynamoDB: metering_events
    participant Redis as Redis: balance cache
    participant PG as PostgreSQL: credit_ledger
    participant BW as Billing Worker

    API->>EB: emit metering event<br/>DetailType: metering.api.completed<br/>idempotency_key: evt_ULID

    EB->>L: trigger (batched, up to 10)

    L->>DDB: ConditionalPutItem<br/>PK=idempotency_key<br/>(idempotency guard)
    alt Already processed
        DDB-->>L: ConditionalCheckFailedException
        L-->>EB: ACK (skip)
    else New event
        DDB-->>L: 200 OK
        L->>Redis: EVAL Lua: DECRBY balance + floor check
        Redis-->>L: new_balance
        alt new_balance < 0
            L->>Redis: INCRBY (rollback)
            L->>API: emit metering.insufficient_credits
        else OK
            L->>PG: async INSERT credit_ledger (debit)
            L->>BW: SQS: billing-reconcile queue
        end
    end

    BW->>PG: verify ledger entry
    BW->>EB: emit billing.usage.recorded
```

### 4.2 EventBridge Event Envelope

```json
{
  "version": "0",
  "id": "evt_01HX...",
  "source": "sawt.api.tts",
  "detail-type": "metering.api.completed",
  "time": "2026-03-12T10:00:00Z",
  "detail": {
    "idempotency_key": "evt_01HX...",
    "org_id": "org_01HW...",
    "user_id": "usr_01HW...",
    "api_key_id": "key_01HW...",
    "product": "tts_standard",
    "quantity": 1500,
    "quantity_unit": "characters",
    "credits_consumed": 15,
    "request_id": "req_01HX...",
    "metadata": {
      "voice_id": "voice_arabella",
      "language": "ar",
      "model": "sawt-tts-v3"
    }
  }
}
```

### 4.3 Lambda MeteringProcessor

```typescript
export const handler = async (event: EventBridgeEvent<'metering.api.completed', MeteringDetail>[]) => {
  for (const record of event.Records) {
    const detail: MeteringDetail = JSON.parse(record.body);

    // 1. Idempotency check — conditional write to DynamoDB
    try {
      await ddb.put({
        TableName: 'metering_events',
        Item: {
          pk: detail.idempotency_key,
          sk: detail.org_id,
          ...detail,
          processed_at: new Date().toISOString(),
          ttl: Math.floor(Date.now() / 1000) + 90 * 86400  // 90-day retention
        },
        ConditionExpression: 'attribute_not_exists(pk)'
      }).promise();
    } catch (err) {
      if (err.code === 'ConditionalCheckFailedException') {
        logger.info({ key: detail.idempotency_key }, 'Duplicate metering event, skipping');
        continue;
      }
      throw err;
    }

    // 2. Atomic Redis balance decrement (Lua)
    const luaResult = await redis.eval(
      DEBIT_LUA_SCRIPT, 1,
      `credits:balance:${detail.org_id}`,
      detail.credits_consumed
    );

    if (luaResult === -1) {
      // Insufficient credits — rollback DDB write, emit event
      await ddb.delete({ TableName: 'metering_events', Key: { pk: detail.idempotency_key, sk: detail.org_id } }).promise();
      await eventBridge.putEvents([{
        Source: 'billing.metering',
        DetailType: 'metering.insufficient_credits',
        Detail: JSON.stringify(detail)
      }]);
      continue;
    }

    // 3. Async PostgreSQL ledger write via SQS
    await sqs.sendMessage({
      QueueUrl: LEDGER_WRITE_QUEUE_URL,
      MessageBody: JSON.stringify({
        action: 'insert_debit',
        org_id: detail.org_id,
        user_id: detail.user_id,
        api_key_id: detail.api_key_id,
        entry_type: 'debit',
        amount: -detail.credits_consumed,
        product: detail.product,
        reference_id: detail.request_id,
        metadata: detail.metadata
      }),
      MessageDeduplicationId: detail.idempotency_key,
      MessageGroupId: detail.org_id
    }).promise();
  }
};
```

### 4.4 Lua Debit Script (Atomic)

```lua
-- DEBIT_LUA_SCRIPT
-- KEYS[1] = credits:balance:{orgId}
-- ARGV[1] = credits to deduct
-- Returns: new balance, or -1 if insufficient

local balance = tonumber(redis.call('GET', KEYS[1]))
if balance == nil then
  -- Cache miss: return -2 (caller will hydrate and retry)
  return -2
end
if balance < tonumber(ARGV[1]) then
  -- Insufficient credits
  return -1
end
local new_balance = redis.call('DECRBY', KEYS[1], ARGV[1])
redis.call('EXPIRE', KEYS[1], 86400)
return new_balance
```

---

## 5. Credit Conversion Rates

### 5.1 Per-Product Rate Table

| Product | Unit | Credits / Unit | Notes |
|---------|------|---------------|-------|
| `tts_standard` | 1 character | 1 credit | Baseline rate |
| `tts_premium` | 1 character | 2 credits | HD voices, SSML |
| `tts_cloned` | 1 character | 3 credits | Custom cloned voice |
| `stt_standard` | 1 second audio | 2 credits | Whisper medium |
| `stt_premium` | 1 second audio | 4 credits | large-v3 + diarization |
| `voice_clone_training` | 1 training job | 500 credits | One-time per voice |
| `dubbing_auto` | 1 source minute | 15 credits | Auto voice match |
| `dubbing_clone` | 1 source minute | 30 credits | Clone voice dubbing |
| `dubbing_rare_lang` | 1 source minute | +8 credits | Surcharge on top of base |
| `translation_only` | 1000 characters | 5 credits | DeepL-backed |
| `forced_alignment` | 1 second audio | 1 credit | Standalone endpoint |

### 5.2 Complexity Multipliers

```typescript
const COMPLEXITY_MULTIPLIERS: Record<string, number> = {
  // Voice count in dubbing
  'speakers_1':   1.0,
  'speakers_2_4': 1.2,
  'speakers_5+':  1.5,

  // Output quality
  'quality_standard': 1.0,
  'quality_hd':       1.5,
  'quality_4k_video': 2.0,
};

function applyMultipliers(baseCredits: number, factors: string[]): number {
  return factors.reduce((credits, factor) =>
    credits * (COMPLEXITY_MULTIPLIERS[factor] ?? 1.0), baseCredits);
}
```

### 5.3 Pre-Consumption Estimate

Provided in API response before job starts:
```typescript
function estimateCredits(request: DubbingRequest): CreditEstimate {
  const minutes = Math.ceil(request.estimatedDurationSec / 60);
  const base = minutes * PRODUCT_RATES['dubbing_auto'];
  const withMultipliers = applyMultipliers(base, [
    request.speakerCount > 4 ? 'speakers_5+' : `speakers_${request.speakerCount}`,
    request.quality ?? 'quality_standard'
  ]);
  return {
    min: Math.floor(withMultipliers * 0.9),
    max: Math.ceil(withMultipliers * 1.15),
    estimate: withMultipliers
  };
}
```

---

## 6. Subscription Management

### 6.1 Pricing Tiers

| Tier | Plan ID | Monthly Credits | Price (USD/mo) | Overage Rate |
|------|---------|----------------|----------------|--------------|
| Free | `free` | 5,000 | $0 | Not available |
| Starter | `starter` | 50,000 | $49 | $0.001/credit |
| Growth | `growth` | 200,000 | $149 | $0.0008/credit |
| Business | `business` | 750,000 | $449 | $0.0006/credit |
| Scale | `scale` | 2,500,000 | $1,199 | $0.0005/credit |
| Enterprise Lite | `ent_lite` | 7,500,000 | $2,999 | $0.0004/credit |
| Enterprise | `enterprise` | Custom | Custom | Custom |

### 6.2 Stripe Integration — Plan CRUD

```typescript
class SubscriptionManager {
  // Create new subscription
  async createSubscription(orgId: string, planId: string, paymentMethodId: string) {
    // 1. Get or create Stripe Customer
    let stripeCustomerId = await this.getStripeCustomerId(orgId);
    if (!stripeCustomerId) {
      const customer = await stripe.customers.create({
        metadata: { org_id: orgId },
        payment_method: paymentMethodId,
        invoice_settings: { default_payment_method: paymentMethodId }
      });
      stripeCustomerId = customer.id;
      await db.query(
        `UPDATE organizations SET stripe_customer_id = $1 WHERE id = $2`,
        [stripeCustomerId, orgId]
      );
    }

    // 2. Create Stripe Subscription
    const subscription = await stripe.subscriptions.create({
      customer: stripeCustomerId,
      items: [{ price: STRIPE_PRICE_IDS[planId] }],
      payment_behavior: 'default_incomplete',
      expand: ['latest_invoice.payment_intent'],
      metadata: { org_id: orgId, plan_id: planId }
    });

    // 3. Mirror to local DB
    await db.query(`
      INSERT INTO subscriptions (id, org_id, stripe_subscription_id, plan_id, status,
        current_period_start, current_period_end, monthly_credits)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    `, [
      genULID(), orgId, subscription.id, planId, subscription.status,
      new Date(subscription.current_period_start * 1000),
      new Date(subscription.current_period_end * 1000),
      PLAN_CREDITS[planId]
    ]);

    // 4. Allocate initial credits
    await this.allocateCredits(orgId, PLAN_CREDITS[planId], 'plan_activation');

    return subscription;
  }

  // Upgrade / downgrade
  async changePlan(orgId: string, newPlanId: string) {
    const sub = await this.getSubscription(orgId);

    // Stripe handles proration automatically
    const updatedSub = await stripe.subscriptions.update(sub.stripe_subscription_id, {
      items: [{
        id: sub.stripe_item_id,
        price: STRIPE_PRICE_IDS[newPlanId]
      }],
      proration_behavior: 'always_invoice',  // immediate invoice for diff
      metadata: { plan_id: newPlanId }
    });

    // Credit delta: if upgrading, grant difference immediately
    const creditDelta = PLAN_CREDITS[newPlanId] - PLAN_CREDITS[sub.plan_id];
    if (creditDelta > 0) {
      await this.allocateCredits(orgId, creditDelta, 'plan_upgrade_proration');
    }
    // If downgrading: excess credits remain until next reset (no clawback)

    await db.query(
      `UPDATE subscriptions SET plan_id=$1, monthly_credits=$2, stripe_subscription_id=$3 WHERE org_id=$4`,
      [newPlanId, PLAN_CREDITS[newPlanId], updatedSub.id, orgId]
    );
  }
}
```

### 6.3 Trial Handling

```typescript
async function createTrialSubscription(orgId: string) {
  const subscription = await stripe.subscriptions.create({
    customer: stripeCustomerId,
    items: [{ price: STRIPE_PRICE_IDS['growth'] }],
    trial_period_days: 14,
    trial_settings: {
      end_behavior: { missing_payment_method: 'pause' }
    },
    metadata: { org_id: orgId, is_trial: 'true' }
  });

  // Grant trial credits immediately
  await allocateCredits(orgId, 50_000, 'trial_grant');

  // Schedule trial-end warning (Day 11)
  await scheduler.scheduleAt(
    new Date(Date.now() + 11 * 86400_000),
    'send_trial_ending_warning',
    { org_id: orgId }
  );
}
```

---

## 7. Overage Handling

### 7.1 Overage Detection Flow

```mermaid
flowchart TD
    A[Metering Event\ncredits_consumed = N] --> B{Current Balance ≥ N?}
    B -->|Yes| C[Normal Debit\nDecrBy Redis + Ledger]
    B -->|No| D{Overage Enabled\nfor this tier?}
    D -->|No - Free| E[Reject Request\n429 Insufficient Credits]
    D -->|Yes - Paid| F[Allow Overage Debit\nRecord in overage_ledger]
    F --> G{Cumulative Overage\nthis cycle?}
    G -->|≥ 80%| H[Notify: 80% threshold]
    G -->|≥ 90%| I[Notify: 90% threshold]
    G -->|= 100% plan limit| J[Notify: 100% used\n+ overage started]
    G -->|≥ overage_limit| K{Hard Limit Set?}
    K -->|Yes| L[Block + Notify\nHard Limit Reached]
    K -->|No| M[Continue Overage\ncap at $500/cycle]
    H & I & J & M --> N[Async: Create Stripe\nUsage Record for overage]
```

### 7.2 Threshold Notifications

```typescript
const THRESHOLDS = [80, 90, 100] as const;

async function checkAndNotifyThresholds(orgId: string) {
  const sub = await getSubscription(orgId);
  const used = sub.monthly_credits - await getBalance(orgId);
  const pct = Math.floor((used / sub.monthly_credits) * 100);

  for (const threshold of THRESHOLDS) {
    const key = `notified:threshold:${orgId}:${sub.current_period_start}:${threshold}`;
    const alreadyNotified = await redis.get(key);

    if (pct >= threshold && !alreadyNotified) {
      await redis.set(key, '1', 'EX', 40 * 86400);  // expire after billing cycle
      await notificationService.send({
        type: `credit_threshold_${threshold}`,
        org_id: orgId,
        data: { used_credits: used, total_credits: sub.monthly_credits, percent: pct }
      });
    }
  }
}
```

### 7.3 Overage Billing via Stripe Usage Records

```typescript
// Called by Billing Worker for each overage debit
async function recordStripeOverage(orgId: string, creditsUsed: number) {
  const sub = await getSubscription(orgId);
  await stripe.subscriptionItems.createUsageRecord(
    sub.stripe_overage_item_id,
    {
      quantity: creditsUsed,
      timestamp: Math.floor(Date.now() / 1000),
      action: 'increment'
    }
  );
}
```

**Overage hard limit:** Configurable per org (`max_overage_credits`). Default = 10× monthly plan credits. When hit, API returns `402 Payment Required` until invoice is settled.

---

## 8. Invoice Generation

### 8.1 Invoice Structure

Monthly invoices are generated by Stripe (automatic) and enriched with Sawt usage breakdown:

```typescript
interface SawtInvoiceLineItem {
  product: string;               // e.g. "tts_standard"
  description: string;           // "Standard TTS - 1,500,000 characters"
  quantity: number;
  unit: string;                  // "characters" | "seconds" | "minutes"
  credits_consumed: number;
  amount_usd_cents: number;
  api_key_ids: string[];         // which API keys drove usage
  voice_ids?: string[];
  period_start: string;
  period_end: string;
}
```

### 8.2 Invoice Generation Flow

```typescript
async function generateInvoiceReport(orgId: string, periodStart: Date, periodEnd: Date) {
  // 1. Aggregate metering_events from DynamoDB for period
  const events = await ddb.query({
    TableName: 'metering_events',
    IndexName: 'org-period-index',
    KeyConditionExpression: 'org_id = :org AND processed_at BETWEEN :start AND :end',
    ExpressionAttributeValues: {
      ':org': orgId,
      ':start': periodStart.toISOString(),
      ':end': periodEnd.toISOString()
    }
  }).promise();

  // 2. Group by product × api_key_id
  const grouped = groupBy(events.Items, item => `${item.product}::${item.api_key_id}`);

  // 3. Compute line items
  const lineItems: SawtInvoiceLineItem[] = Object.entries(grouped).map(([key, items]) => {
    const [product, apiKeyId] = key.split('::');
    return {
      product,
      description: buildDescription(product, items),
      quantity: sum(items, 'quantity'),
      unit: PRODUCT_UNITS[product],
      credits_consumed: sum(items, 'credits_consumed'),
      amount_usd_cents: 0,  // included in subscription, 0 unless overage
      api_key_ids: [apiKeyId],
    };
  });

  // 4. Compute overage charges
  const overageItems = await computeOverageLineItems(orgId, periodStart, periodEnd);

  // 5. Store invoice report
  await db.query(`
    INSERT INTO invoice_reports (id, org_id, stripe_invoice_id, period_start, period_end,
      line_items, total_credits_consumed, total_overage_usd_cents, generated_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
  `, [genULID(), orgId, stripeInvoiceId, periodStart, periodEnd,
      JSON.stringify([...lineItems, ...overageItems]),
      sum(lineItems, 'credits_consumed'),
      sum(overageItems, 'amount_usd_cents')]);
}
```

---

## 9. Real-Time Balance Check

### 9.1 Pre-Request Check (Kong Plugin)

The API Gateway performs a real-time balance check before routing to any metered API service:

```lua
-- Kong plugin: sawt-credit-check (Lua)
local redis = require "resty.redis"

local function check_balance(org_id, estimated_credits)
  local red = redis:new()
  red:connect(REDIS_HOST, REDIS_PORT)

  -- Try Redis first (fast path)
  local balance, err = red:get("credits:balance:" .. org_id)
  if balance == ngx.null or balance == nil then
    -- Cache miss: call Billing Service gRPC to hydrate
    balance = billing_grpc.get_balance(org_id)
    red:set("credits:balance:" .. org_id, balance, "EX", 86400)
  end

  balance = tonumber(balance)
  if balance == nil or balance < estimated_credits then
    return false, balance
  end
  return true, balance
end

-- In access phase:
local ok, balance = check_balance(kong.request.get_header("X-Org-Id"), estimated_credits)
if not ok then
  kong.response.exit(402, {
    error = "insufficient_credits",
    balance = balance,
    required = estimated_credits,
    upgrade_url = "https://app.sawtai.com/billing/upgrade"
  })
end
```

### 9.2 Atomic Debit (Lua Script)

The full Lua script used in the MeteringProcessor Lambda for atomic debit:

```lua
-- Full debit script with overage detection
-- KEYS[1] = credits:balance:{orgId}
-- KEYS[2] = credits:overage:{orgId}:{billingPeriod}
-- ARGV[1] = credits to deduct
-- ARGV[2] = monthly_plan_credits (for overage check)
-- ARGV[3] = overage_enabled (0 or 1)
-- Returns: {new_balance, overage_amount, error_code}
--   error_code: 0=ok, -1=insufficient+no_overage, -2=cache_miss

local balance = tonumber(redis.call('GET', KEYS[1]))
if balance == nil then return {0, 0, -2} end

local to_deduct = tonumber(ARGV[1])
local plan_credits = tonumber(ARGV[2])
local overage_enabled = tonumber(ARGV[3])

if balance >= to_deduct then
  -- Normal path
  local new_bal = redis.call('DECRBY', KEYS[1], to_deduct)
  redis.call('EXPIRE', KEYS[1], 86400)
  return {new_bal, 0, 0}
else
  -- Balance < required
  if overage_enabled == 0 then
    return {balance, 0, -1}
  end
  -- Overage path: debit anyway, record overage
  local overage = to_deduct - balance
  redis.call('SET', KEYS[1], 0)
  redis.call('INCRBY', KEYS[2], overage)
  redis.call('EXPIRE', KEYS[2], 40 * 86400)
  return {0, overage, 0}
end
```

---

## 10. Database Schema

### 10.1 PostgreSQL — `credit_ledger`

```sql
CREATE TABLE credit_ledger (
  id               VARCHAR(26)     PRIMARY KEY,   -- ULID
  org_id           VARCHAR(26)     NOT NULL REFERENCES organizations(id),
  user_id          VARCHAR(26),
  api_key_id       VARCHAR(26),
  entry_type       VARCHAR(30)     NOT NULL,
    -- allocation | debit | refund | reservation | reservation_release
    -- overage_charge | admin_adjustment | trial_grant
  amount           INTEGER         NOT NULL,       -- signed: positive = credit, negative = debit
  product          VARCHAR(50),                    -- e.g. 'tts_standard', 'dubbing_auto'
  reference_id     VARCHAR(26),                    -- request_id / job_id
  balance_after    INTEGER,                        -- denormalized for fast balance-at-point queries
  description      TEXT,
  metadata         JSONB           DEFAULT '{}',
  created_at       TIMESTAMPTZ     NOT NULL DEFAULT now()
);

-- Index for balance computation in current billing period
CREATE INDEX idx_ledger_org_created     ON credit_ledger(org_id, created_at DESC);
CREATE INDEX idx_ledger_reference       ON credit_ledger(reference_id);
CREATE INDEX idx_ledger_org_type        ON credit_ledger(org_id, entry_type);

-- Prevent mutation (enforced via application + revoke UPDATE/DELETE on role)
-- ALTER TABLE credit_ledger ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY ledger_insert_only ON credit_ledger FOR INSERT WITH CHECK (true);
```

### 10.2 PostgreSQL — `subscriptions`

```sql
CREATE TABLE subscriptions (
  id                        VARCHAR(26)   PRIMARY KEY,
  org_id                    VARCHAR(26)   NOT NULL UNIQUE REFERENCES organizations(id),
  stripe_subscription_id    VARCHAR(64)   UNIQUE NOT NULL,
  stripe_customer_id        VARCHAR(64)   NOT NULL,
  stripe_item_id            VARCHAR(64),           -- main subscription item
  stripe_overage_item_id    VARCHAR(64),           -- metered overage item
  plan_id                   VARCHAR(30)   NOT NULL,
  status                    VARCHAR(20)   NOT NULL, -- active|trialing|past_due|cancelled|paused
  monthly_credits           INTEGER       NOT NULL,
  overage_enabled           BOOLEAN       DEFAULT TRUE,
  max_overage_credits       INTEGER,               -- hard cap, NULL = no hard cap
  current_period_start      TIMESTAMPTZ   NOT NULL,
  current_period_end        TIMESTAMPTZ   NOT NULL,
  trial_end                 TIMESTAMPTZ,
  cancel_at_period_end      BOOLEAN       DEFAULT FALSE,
  cancelled_at              TIMESTAMPTZ,
  metadata                  JSONB         DEFAULT '{}',
  created_at                TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX idx_subscriptions_stripe ON subscriptions(stripe_subscription_id);
CREATE INDEX idx_subscriptions_status ON subscriptions(status);
```

### 10.3 DynamoDB — `metering_events`

**Table:** `sawt-metering-events`
**Billing:** On-demand (pay-per-request)

| Attribute | Type | Description |
|-----------|------|-------------|
| `pk` (PK) | String | `idempotency_key` (ULID) |
| `sk` (SK) | String | `org_id` |
| `org_id` | String | Organization ID |
| `user_id` | String | User ID |
| `api_key_id` | String | API Key ID |
| `product` | String | Product identifier |
| `quantity` | Number | Raw quantity (chars/seconds/etc.) |
| `credits_consumed` | Number | Credits debited |
| `request_id` | String | Source request ID |
| `processed_at` | String | ISO8601 timestamp |
| `metadata` | Map | Product-specific metadata |
| `ttl` | Number | Unix epoch — 90-day retention |

**GSI: `org-period-index`**
- PK: `org_id`
- SK: `processed_at`
- Projection: ALL

### 10.4 PostgreSQL — `invoices`

```sql
CREATE TABLE invoice_reports (
  id                       VARCHAR(26)   PRIMARY KEY,
  org_id                   VARCHAR(26)   NOT NULL REFERENCES organizations(id),
  stripe_invoice_id        VARCHAR(64)   UNIQUE,
  period_start             TIMESTAMPTZ   NOT NULL,
  period_end               TIMESTAMPTZ   NOT NULL,
  line_items               JSONB         NOT NULL DEFAULT '[]',
  total_credits_consumed   INTEGER       NOT NULL DEFAULT 0,
  total_overage_usd_cents  INTEGER       NOT NULL DEFAULT 0,
  total_amount_usd_cents   INTEGER       NOT NULL DEFAULT 0,
  status                   VARCHAR(20)   DEFAULT 'draft', -- draft|open|paid|void|uncollectible
  pdf_url                  VARCHAR(2048),
  generated_at             TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX idx_invoices_org         ON invoice_reports(org_id, period_start DESC);
CREATE INDEX idx_invoices_stripe      ON invoice_reports(stripe_invoice_id);
```

### 10.5 PostgreSQL — `payment_methods`

```sql
CREATE TABLE payment_methods (
  id                  VARCHAR(26)   PRIMARY KEY,
  org_id              VARCHAR(26)   NOT NULL REFERENCES organizations(id),
  stripe_pm_id        VARCHAR(64)   NOT NULL UNIQUE,
  type                VARCHAR(20)   NOT NULL,  -- card | us_bank_account | sepa_debit
  last4               CHAR(4),
  brand               VARCHAR(20),             -- visa | mastercard | amex
  exp_month           SMALLINT,
  exp_year            SMALLINT,
  is_default          BOOLEAN       DEFAULT FALSE,
  billing_name        VARCHAR(256),
  billing_email       VARCHAR(256),
  created_at          TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX idx_pm_org ON payment_methods(org_id, is_default);
```

---

## 11. Webhook Integration

### 11.1 Stripe Webhook Handler

```typescript
// POST /internal/webhooks/stripe
export async function stripeWebhookHandler(req: Request, res: Response) {
  const sig = req.headers['stripe-signature'] as string;
  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(req.rawBody, sig, STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    logger.warn({ err }, 'Invalid Stripe webhook signature');
    return res.status(400).send('Invalid signature');
  }

  // Idempotency: check if already processed
  const processed = await redis.get(`stripe:webhook:${event.id}`);
  if (processed) return res.status(200).json({ received: true, duplicate: true });

  await redis.set(`stripe:webhook:${event.id}`, '1', 'EX', 7 * 86400);

  await webhookRouter(event);
  res.status(200).json({ received: true });
}
```

### 11.2 Event Routing

```typescript
async function webhookRouter(event: Stripe.Event) {
  switch (event.type) {
    case 'invoice.payment_succeeded':
      await handlePaymentSucceeded(event.data.object as Stripe.Invoice);
      break;
    case 'invoice.payment_failed':
      await handlePaymentFailed(event.data.object as Stripe.Invoice);
      break;
    case 'customer.subscription.updated':
      await handleSubscriptionUpdated(event.data.object as Stripe.Subscription);
      break;
    case 'customer.subscription.deleted':
      await handleSubscriptionCancelled(event.data.object as Stripe.Subscription);
      break;
    case 'customer.subscription.trial_will_end':
      await handleTrialEnding(event.data.object as Stripe.Subscription);
      break;
    case 'payment_method.attached':
      await syncPaymentMethod(event.data.object as Stripe.PaymentMethod);
      break;
    default:
      logger.debug({ type: event.type }, 'Unhandled Stripe webhook event');
  }
}
```

### 11.3 Payment Succeeded Handler

```typescript
async function handlePaymentSucceeded(invoice: Stripe.Invoice) {
  const orgId = invoice.metadata?.org_id;
  if (!orgId) return;

  // 1. Update invoice status
  await db.query(
    `UPDATE invoice_reports SET status='paid' WHERE stripe_invoice_id=$1`,
    [invoice.id]
  );

  // 2. If subscription renewing, the subscription.updated webhook handles credit reset
  // (credits are reset via handleSubscriptionUpdated, not here)

  // 3. If past_due recovering: re-enable API access
  const sub = await getSubscription(orgId);
  if (sub.status === 'past_due') {
    await db.query(
      `UPDATE subscriptions SET status='active' WHERE org_id=$1`,
      [orgId]
    );
    await notificationService.send({ type: 'payment_recovered', org_id: orgId });
  }

  // 4. Emit billing event
  await eventBridge.putEvents([{
    Source: 'billing.payments',
    DetailType: 'payment.succeeded',
    Detail: JSON.stringify({ org_id: orgId, invoice_id: invoice.id, amount: invoice.amount_paid })
  }]);
}
```

### 11.4 Payment Failed Handler

```typescript
async function handlePaymentFailed(invoice: Stripe.Invoice) {
  const orgId = invoice.metadata?.org_id;
  if (!orgId) return;

  const attemptCount = invoice.attempt_count;

  // 1. Update local status
  await db.query(
    `UPDATE subscriptions SET status='past_due' WHERE org_id=$1`,
    [orgId]
  );

  // 2. Graduated response
  if (attemptCount === 1) {
    // Notify only — API still works
    await notificationService.send({ type: 'payment_failed_warning', org_id: orgId, attempt: 1 });
  } else if (attemptCount === 2) {
    // Soft limit: downgrade to free-tier credit cap
    await applySoftLimit(orgId);
    await notificationService.send({ type: 'payment_failed_soft_limit', org_id: orgId, attempt: 2 });
  } else if (attemptCount >= 3) {
    // Hard suspension: API blocked
    await suspendOrg(orgId);
    await notificationService.send({ type: 'account_suspended', org_id: orgId });
  }
}
```

### 11.5 Subscription Updated Handler

```typescript
async function handleSubscriptionUpdated(subscription: Stripe.Subscription) {
  const orgId = subscription.metadata?.org_id;
  if (!orgId) return;

  const newPlanId = subscription.metadata?.plan_id;
  const isRenewal = subscription.current_period_start > (await getLastPeriodStart(orgId));

  await db.query(`
    UPDATE subscriptions
    SET status=$1, plan_id=$2, current_period_start=$3, current_period_end=$4,
        monthly_credits=$5, updated_at=now()
    WHERE org_id=$6
  `, [
    subscription.status, newPlanId,
    new Date(subscription.current_period_start * 1000),
    new Date(subscription.current_period_end * 1000),
    PLAN_CREDITS[newPlanId],
    orgId
  ]);

  // Trigger credit reset on renewal
  if (isRenewal) {
    await resetCredits(orgId, newPlanId);
  }
}
```

---

## 12. Credit Reset

### 12.1 Monthly Reset Logic

Credits reset at the start of each billing cycle. **No rollover** — unused credits expire.

```typescript
async function resetCredits(orgId: string, planId: string) {
  const newCredits = PLAN_CREDITS[planId];
  const periodKey = getCurrentPeriodKey(orgId); // e.g. "2026-03"

  // 1. Write allocation entry to ledger (source of truth)
  await db.query(`
    INSERT INTO credit_ledger
      (id, org_id, entry_type, amount, description, metadata, created_at)
    VALUES
      ($1, $2, 'allocation', $3, $4, $5, now())
  `, [
    genULID(), orgId, newCredits,
    `Monthly credit allocation - ${planId} - ${periodKey}`,
    JSON.stringify({ plan_id: planId, period: periodKey })
  ]);

  // 2. Reset Redis balance (overwrite — previous cycle's balance expires)
  await redis.set(
    `credits:balance:${orgId}`,
    newCredits,
    'EX', 86400
  );

  // 3. Clear overage counter for new period
  await redis.del(`credits:overage:${orgId}:${getPreviousPeriodKey(orgId)}`);

  // 4. Clear threshold notification flags
  for (const threshold of [80, 90, 100]) {
    await redis.del(`notified:threshold:${orgId}:*:${threshold}`);
  }

  // 5. Emit allocation event for metering records
  await eventBridge.putEvents([{
    Source: 'billing.credits',
    DetailType: 'credits.allocated',
    Detail: JSON.stringify({ org_id: orgId, credits: newCredits, plan_id: planId, period: periodKey })
  }]);

  logger.info({ org_id: orgId, plan_id: planId, credits: newCredits }, 'Monthly credits reset');
}
```

### 12.2 No-Rollover Policy

```typescript
// Unused credits are NOT carried forward.
// At reset, the new balance is set to plan_credits regardless of previous balance.
// This is enforced by using SET (overwrite) not INCRBY in the reset logic above.

// If a customer wants to avoid losing credits:
// - They can purchase credit add-ons (one-time purchase, 1-year expiry)
// - Enterprise plans can negotiate rollover in contract
```

### 12.3 Credit Add-On Purchases

```typescript
// One-time credit top-up (separate from subscription)
async function purchaseCreditAddOn(orgId: string, creditPackage: CreditPackage) {
  // CreditPackage: { credits: 100_000, price_usd_cents: 7900, expiry_days: 365 }

  const paymentIntent = await stripe.paymentIntents.create({
    amount: creditPackage.price_usd_cents,
    currency: 'usd',
    customer: await getStripeCustomerId(orgId),
    metadata: { org_id: orgId, type: 'credit_addon', credits: creditPackage.credits }
  });

  // Credits provisioned upon payment_intent.succeeded webhook
  return paymentIntent;
}

async function handleCreditAddonPayment(paymentIntent: Stripe.PaymentIntent) {
  const orgId = paymentIntent.metadata.org_id;
  const credits = parseInt(paymentIntent.metadata.credits);

  await db.query(`
    INSERT INTO credit_ledger (id, org_id, entry_type, amount, description, metadata)
    VALUES ($1, $2, 'allocation', $3, $4, $5)
  `, [genULID(), orgId, credits, 'Credit add-on purchase',
      JSON.stringify({ stripe_pi: paymentIntent.id, expiry_days: 365 })]);

  await redis.incrby(`credits:balance:${orgId}`, credits);
}
```

---

## 13. API Endpoints

### 13.1 Endpoint Summary

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| GET | `/v1/billing/balance` | Current credit balance | API Key / JWT |
| GET | `/v1/billing/usage` | Usage breakdown for period | API Key / JWT |
| GET | `/v1/billing/usage/realtime` | Live usage stats | API Key / JWT |
| GET | `/v1/billing/invoices` | List invoices | JWT |
| GET | `/v1/billing/invoices/\{id\}` | Get invoice details | JWT |
| POST | `/v1/billing/subscribe` | Create/change subscription | JWT |
| DELETE | `/v1/billing/subscribe` | Cancel subscription | JWT |
| GET | `/v1/billing/subscription` | Current subscription details | JWT |
| GET | `/v1/billing/payment-methods` | List payment methods | JWT |
| POST | `/v1/billing/payment-methods` | Attach payment method | JWT |
| DELETE | `/v1/billing/payment-methods/\{id\}` | Remove payment method | JWT |
| POST | `/v1/billing/credits/purchase` | Buy credit add-on | JWT |

### 13.2 GET /v1/billing/balance

```http
GET /v1/billing/balance
Authorization: Bearer {api_key_or_jwt}
```

**Response `200 OK`:**
```json
{
  "org_id": "org_01HW...",
  "balance": 184320,
  "plan_credits": 200000,
  "used_credits": 15680,
  "usage_percent": 7.84,
  "overage_credits": 0,
  "period_start": "2026-03-01T00:00:00Z",
  "period_end": "2026-03-31T23:59:59Z",
  "days_remaining": 19,
  "thresholds": {
    "80_percent_notified": false,
    "90_percent_notified": false,
    "100_percent_notified": false
  }
}
```

### 13.3 GET /v1/billing/usage

```http
GET /v1/billing/usage?period=2026-03&group_by=product&api_key_id=key_...
Authorization: Bearer {jwt}
```

**Response `200 OK`:**
```json
{
  "period": "2026-03",
  "total_credits_consumed": 15680,
  "breakdown": [
    {
      "product": "tts_standard",
      "description": "Standard TTS",
      "quantity": 8500000,
      "unit": "characters",
      "credits_consumed": 8500,
      "percentage": 54.2
    },
    {
      "product": "dubbing_auto",
      "description": "Dubbing (Auto Voice Match)",
      "quantity": 473,
      "unit": "source_minutes",
      "credits_consumed": 7095,
      "percentage": 45.3
    }
  ],
  "by_api_key": {
    "key_01HW...": { "credits": 10240, "label": "Production" },
    "key_01HX...": { "credits": 5440,  "label": "Staging" }
  }
}
```

### 13.4 POST /v1/billing/subscribe

```http
POST /v1/billing/subscribe
Authorization: Bearer {jwt}
Content-Type: application/json

{
  "plan_id": "growth",
  "payment_method_id": "pm_1234...",
  "proration_behavior": "always_invoice"
}
```

**Response `200 OK`:**
```json
{
  "subscription_id": "sub_1234...",
  "plan_id": "growth",
  "status": "active",
  "monthly_credits": 200000,
  "current_period_end": "2026-04-12T00:00:00Z",
  "client_secret": null
}
```

---

*End of Billing & Metering LLD*
