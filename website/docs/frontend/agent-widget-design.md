---
sidebar_position: 2
title: "Agent Widget Design"
---

# Embeddable Agent Widget Design — Sawt AI

## Overview

The Sawt AI Agent Widget is a lightweight, framework-agnostic embeddable component that allows any website or app to add a voice/text AI agent in minutes. It is distributed as:

1. A **standalone JavaScript bundle** (Preact, < 50 KB gzipped) loaded via `<script>` tag
2. A **Web Component** (`<sawt-agent>`) for clean, framework-agnostic embedding
3. A **React/Vue/Angular npm package** wrapping the core Web Component
4. An **iframe fallback** for environments with strict CSP

---

## 1. Architecture

### System Overview

```mermaid
graph TD
  subgraph Host Page
    A[<sawt-agent> Custom Element] --> B[Shadow DOM Widget UI]
    B --> C[Widget Core - Preact]
  end

  subgraph Widget Core
    C --> D[Auth Module - Signed URL]
    C --> E[Transport Layer]
    C --> F[Audio Engine - Web Audio API]
    C --> G[UI State Machine]
  end

  subgraph Transport
    E --> H[WebSocket - Sawt AI API]
    H --> I[LiveKit WebRTC - Audio Track]
  end

  subgraph Backend
    J[Sawt AI Widget Gateway]
    K[LiveKit SFU]
    L[Agent Runner]
    J --> K
    J --> L
    H --> J
    I --> K
  end
```

### Bundle Composition

| Module | Library | Size (gzip) |
|---|---|---|
| UI Framework | Preact 10 | ~4 KB |
| State | Preact Signals | ~2 KB |
| WebSocket client | Native | 0 KB |
| LiveKit Audio | livekit-client (audio-only tree-shake) | ~28 KB |
| Animation | CSS only | 0 KB |
| i18n (AR + EN strings) | Inline JSON | ~3 KB |
| Widget logic | Custom | ~8 KB |
| **Total** | | **~45 KB** |

### Shadow DOM Isolation

The widget renders inside a **Shadow DOM** root to guarantee style isolation from the host page:

```typescript
class SawtAgentElement extends HTMLElement {
  private shadow: ShadowRoot;

  connectedCallback() {
    this.shadow = this.attachShadow({ mode: 'open' });
    const style  = document.createElement('style');
    style.textContent = BUNDLED_CSS;          // full widget CSS, scoped
    const container = document.createElement('div');
    this.shadow.appendChild(style);
    this.shadow.appendChild(container);
    render(<Widget config={this.getConfig()} />, container);
  }

  private getConfig(): WidgetConfig {
    return {
      agentId:   this.getAttribute('agent-id')!,
      theme:     this.getAttribute('theme') ?? 'light',
      mode:      (this.getAttribute('mode') ?? 'voice') as 'voice' | 'text' | 'auto',
      position:  (this.getAttribute('position') ?? 'bottom-end') as Position,
      lang:      this.getAttribute('lang') ?? 'ar',
    };
  }
}
customElements.define('sawt-agent', SawtAgentElement);
```

---

## 2. Integration Methods

### Method A: Script Tag + Custom Element (Recommended)

```html
<!-- Load once in <head> -->
<script src="https://cdn.sawt.ai/widget/v1/sawt-agent.js" defer></script>

<!-- Place anywhere in <body> -->
<sawt-agent
  agent-id="agt_live_xxxx"
  theme="light"
  mode="voice"
  lang="ar"
  position="bottom-end"
></sawt-agent>
```

### Method B: npm Package — React

```bash
npm install @sawt-ai/agent-widget
```

```tsx
import { SawtAgent } from '@sawt-ai/agent-widget/react';

export default function App() {
  return (
    <>
      <YourApp />
      <SawtAgent
        agentId="agt_live_xxxx"
        theme="dark"
        mode="auto"
        lang="ar"
        onMessage={(msg) => console.log(msg)}
        onConnect={() => analytics.track('agent_started')}
      />
    </>
  );
}
```

### Method C: npm Package — Vue 3

```vue
<script setup>
import { SawtAgent } from '@sawt-ai/agent-widget/vue';
</script>

<template>
  <SawtAgent agent-id="agt_live_xxxx" theme="light" mode="text" lang="ar" />
</template>
```

### Method D: iframe Fallback

For sites with strict CSP that block custom elements:

```html
<iframe
  src="https://widget.sawt.ai/embed?agent=agt_live_xxxx&theme=light&lang=ar"
  style="border:none; width:80px; height:80px; position:fixed; bottom:24px; right:24px;"
  allow="microphone; autoplay"
  id="sawt-iframe"
></iframe>
```

The iframe uses `postMessage` for the Events API (see Section 9).

---

## 3. Authentication

### Signed URL Architecture

API keys are **never exposed** in frontend code. The host backend generates a short-lived signed URL:

```mermaid
sequenceDiagram
  participant Browser
  participant HostBackend
  participant SawtAPI

  Browser->>HostBackend: GET /api/sawt-token (authenticated user)
  HostBackend->>SawtAPI: POST /v1/widget/sessions\n{agent_id, user_id, metadata, ttl: 3600}
  SawtAPI-->>HostBackend: {session_token, livekit_url, expires_at}
  HostBackend-->>Browser: {session_token, livekit_url}
  Browser->>SawtAPI: WebSocket connect with session_token
  SawtAPI-->>Browser: Session established
```

### Widget Token Flow

```typescript
// Host backend (Node.js example)
app.get('/api/sawt-token', requireAuth, async (req, res) => {
  const session = await sawtClient.widgetSessions.create({
    agentId: 'agt_live_xxxx',
    userId:  req.user.id,
    metadata: { name: req.user.name, plan: req.user.plan },
    ttl: 3600,
  });
  res.json({ sessionToken: session.token, livekitUrl: session.livekitUrl });
});
```

```typescript
// Widget config — no API key, only dynamic token endpoint
<sawt-agent
  agent-id="agt_live_xxxx"
  token-url="/api/sawt-token"   <!-- widget fetches token automatically -->
></sawt-agent>
```

### Token Refresh

- Widget auto-refreshes token 5 minutes before expiry
- On refresh failure, widget shows a "reconnect" nudge, does not error silently

---

## 4. Communication Architecture

```mermaid
sequenceDiagram
  participant User
  participant Widget
  participant SawtWS as Sawt WebSocket API
  participant LiveKit

  User->>Widget: Tap mic button
  Widget->>SawtWS: {type: "session.start", session_token}
  SawtWS-->>Widget: {type: "session.ready", livekit_token}
  Widget->>LiveKit: Connect room (audio publish)
  User->>Widget: Speaks
  Widget->>LiveKit: Publish audio track (Opus 48kHz)
  LiveKit->>SawtWS: Audio stream → STT → LLM → TTS
  SawtWS-->>Widget: {type: "transcript.partial", text}
  LiveKit-->>Widget: Agent audio track (subscribe)
  Widget->>User: Play agent voice response
  SawtWS-->>Widget: {type: "transcript.final", text, turn_id}
```

### WebSocket Message Types

| Direction | Type | Payload |
|---|---|---|
| Client → Server | `session.start` | `\{ session_token \}` |
| Server → Client | `session.ready` | `\{ livekit_token, livekit_url \}` |
| Server → Client | `transcript.partial` | `\{ text, speaker, turn_id \}` |
| Server → Client | `transcript.final` | `\{ text, speaker, turn_id, duration_ms \}` |
| Server → Client | `agent.thinking` | `\{ turn_id \}` |
| Server → Client | `agent.speaking` | `\{ turn_id, text \}` |
| Client → Server | `text.message` | `\{ text, turn_id \}` |
| Server → Client | `session.end` | `\{ reason, summary \}` |
| Server → Client | `error` | `\{ code, message \}` |

---

## 5. Widget Features and States

### State Machine

```mermaid
stateDiagram-v2
  [*] --> Idle: Page load
  Idle --> Connecting: User clicks FAB
  Connecting --> Active: Session established
  Active --> UserSpeaking: VAD detects speech
  UserSpeaking --> Processing: VAD end-of-speech
  Processing --> AgentSpeaking: Agent response ready
  AgentSpeaking --> Active: Playback complete
  Active --> Minimized: User minimizes
  Minimized --> Active: User expands
  Active --> Idle: User ends session
  Connecting --> Error: Connection failed
  Error --> Idle: Retry / dismiss
```

### Display Modes

**Floating Button (default)**
- Fixed position, circular FAB (56×56px minimum)
- Configurable position: `bottom-end`, `bottom-start`, `top-end`, `top-start`
- Pulse animation when agent is speaking
- Unread message badge for text messages received while minimized

**Expanded Panel**
- Slides up from FAB (mobile) or pops up as card (desktop)
- Dimensions: 360×520px desktop, full-width sheet on mobile
- Contains: conversation history, input controls, status bar

**Inline Embed**
- No FAB; widget renders at full size in a designated container
- `position="inline"` attribute + host element `id` reference
- Useful for dedicated support page sections

**Minimized State**
- Panel collapsed, FAB visible with activity indicator
- Messages still received and queued; badge shows count

### Input Controls

- **Voice mode**: Large circular mic button, VAD-based auto-send, level meter ring
- **Text mode**: Input field with Arabic keyboard-aware sizing, send button, emoji (future)
- **Auto mode**: Switches dynamically; defaults to voice on mobile, text on desktop

---

## 6. Theming

### CSS Custom Properties

```css
/* Applied to :host in Shadow DOM */
:host {
  /* Brand colors */
  --sawt-primary:           #0E7490;
  --sawt-primary-foreground:#FFFFFF;
  --sawt-accent:            #C9A84C;

  /* Surfaces */
  --sawt-background:        #FFFFFF;
  --sawt-surface:           #F8FAFC;
  --sawt-border:            #E2E8F0;

  /* Text */
  --sawt-text:              #0F172A;
  --sawt-text-muted:        #64748B;

  /* Feedback */
  --sawt-error:             #DC2626;
  --sawt-success:           #16A34A;

  /* Geometry */
  --sawt-radius:            12px;
  --sawt-fab-size:          56px;

  /* Typography */
  --sawt-font:              'Noto Sans Arabic', 'Inter', sans-serif;
  --sawt-font-size:         15px;
}
```

### Host Override Example

```html
<sawt-agent
  agent-id="agt_live_xxxx"
  style="
    --sawt-primary: #7C3AED;
    --sawt-accent:  #F59E0B;
    --sawt-radius:  8px;
    --sawt-fab-size: 60px;
  "
></sawt-agent>
```

### Preset Themes

| Theme | `theme` attribute | Description |
|---|---|---|
| Light | `light` | White surface, teal primary |
| Dark | `dark` | Slate-900 surface, teal primary |
| High Contrast | `high-contrast` | WCAG AAA compliant |
| Brand Neutral | `neutral` | Gray palette, accent via custom properties |

### RTL Support

```css
/* Widget automatically sets dir from lang attribute */
:host([lang^="ar"]) .widget-panel {
  direction: rtl;
  text-align: right;
}
:host([lang^="ar"]) .message-bubble.user {
  margin-inline-start: auto;
  margin-inline-end: 0;
  border-radius: var(--sawt-radius) 4px var(--sawt-radius) var(--sawt-radius);
}
```

---

## 7. Accessibility

### ARIA Implementation

```html
<!-- FAB -->
<button
  role="button"
  aria-label="افتح المساعد الذكي"
  aria-expanded="false"
  aria-controls="sawt-panel"
  aria-haspopup="dialog"
>

<!-- Panel -->
<div
  id="sawt-panel"
  role="dialog"
  aria-label="محادثة مع المساعد الذكي"
  aria-live="polite"
  aria-atomic="false"
>

<!-- Live transcript region -->
<div role="log" aria-live="polite" aria-label="سجل المحادثة">
  <!-- Each message announced as it arrives -->
</div>

<!-- Mic button -->
<button
  role="button"
  aria-label="ابدأ التسجيل الصوتي"
  aria-pressed="false"
>
```

### Keyboard Navigation

| Key | Action |
|---|---|
| `Tab` | Move focus into widget when FAB focused |
| `Enter` / `Space` | Activate FAB / buttons |
| `Escape` | Minimize/close panel |
| `M` (while panel focused) | Toggle mic |
| `Arrow keys` | Scroll conversation history |

### Focus Management

- Focus trapped within panel when open (ARIA modal pattern)
- On close, focus returns to FAB
- Skip-link for screen readers to bypass widget

### Screen Reader Announcements

- "المساعد يتحدث" announced when agent speech begins
- "جاهز للاستماع" announced when mic activates
- Each transcript segment announced via `aria-live="polite"`

---

## 8. Mobile Optimization

### Responsive Behavior

- `< 640px`: Panel opens as bottom sheet (full width, 70vh max height)
- Touch targets minimum 44×44px per WCAG 2.5.5
- Mic button enlarged to 72px on mobile for voice-primary UX
- Swipe down to minimize panel (touch gesture via Pointer Events API)

### Orientation Handling

```typescript
const mq = window.matchMedia('(orientation: landscape)');
mq.addEventListener('change', (e) => {
  if (e.matches && isMobile()) {
    // Landscape mobile: reduce panel height, keep accessible
    panelStyle.maxHeight = '80vh';
  }
});
```

### Virtual Keyboard Avoidance

```typescript
// Detect virtual keyboard via Visual Viewport API
window.visualViewport?.addEventListener('resize', () => {
  const keyboardHeight = window.innerHeight - (window.visualViewport?.height ?? window.innerHeight);
  if (keyboardHeight > 100) {
    // Shift panel up above keyboard
    panelEl.style.bottom = `${keyboardHeight + 16}px`;
  }
});
```

### Audio Permissions

- Microphone permission requested only on first voice mode interaction (not on page load)
- Graceful fallback to text mode if permission denied
- Safari iOS: audio context resumed on user gesture (required by WebKit policy)

---

## 9. Events API

### Available Events

```typescript
interface SawtAgentEvents {
  onConnect:      () => void;
  onDisconnect:   (reason: string) => void;
  onMessage:      (msg: AgentMessage) => void;
  onError:        (error: WidgetError) => void;
  onModeChange:   (mode: 'voice' | 'text') => void;
  onTranscript:   (segment: TranscriptSegment) => void;
  onSessionEnd:   (summary: SessionSummary) => void;
}

interface AgentMessage {
  id:        string;
  speaker:   'user' | 'agent';
  text:      string;
  timestamp: number;
  audio_url?: string;
}
```

### React Usage

```tsx
<SawtAgent
  agentId="agt_live_xxxx"
  onConnect={() => analytics.track('widget_connected')}
  onMessage={(msg) => {
    if (msg.speaker === 'user') captureUserIntent(msg.text);
  }}
  onSessionEnd={(summary) => {
    saveChatTranscript(summary.transcript);
    setCsat(summary.csat_score);
  }}
  onError={(err) => {
    if (err.code === 'QUOTA_EXCEEDED') showUpgradeModal();
  }}
/>
```

### Script Tag Usage (Custom Events)

```javascript
const widget = document.querySelector('sawt-agent');

widget.addEventListener('sawt:connect',    () => console.log('connected'));
widget.addEventListener('sawt:message',    (e) => console.log(e.detail));
widget.addEventListener('sawt:disconnect', (e) => console.log(e.detail.reason));
widget.addEventListener('sawt:error',      (e) => console.error(e.detail));
widget.addEventListener('sawt:modeChange', (e) => console.log(e.detail.mode));
```

### iframe postMessage Events

```javascript
window.addEventListener('message', (e) => {
  if (e.origin !== 'https://widget.sawt.ai') return;
  const { type, payload } = e.data;
  // type: 'sawt:connect' | 'sawt:message' | 'sawt:disconnect' | ...
});
```

### Imperative API

```javascript
const widget = document.querySelector('sawt-agent');
widget.open();                  // Programmatically expand panel
widget.close();                 // Minimize to FAB
widget.sendMessage('مرحبا');    // Inject text message
widget.setTheme('dark');        // Change theme at runtime
widget.destroy();               // Remove and clean up
```

---

## 10. Bundle Optimization

### Build Configuration (Vite)

```typescript
// vite.config.widget.ts
export default defineConfig({
  build: {
    lib: {
      entry: 'src/widget/index.tsx',
      name: 'SawtAgent',
      fileName: 'sawt-agent',
      formats: ['iife', 'es'],
    },
    rollupOptions: {
      external: [],        // Zero external deps — fully self-contained
      output: {
        inlineDynamicImports: true,
        manualChunks: undefined,
      },
    },
    minify: 'terser',
    terserOptions: { compress: { drop_console: true } },
    target: 'es2018',
  },
  plugins: [
    preact(),
    visualizer({ gzipSize: true }),  // Bundle analysis
  ],
});
```

### CDN Delivery

```
CloudFront Distribution: cdn.sawt.ai

/widget/
  v1/                         ← Major version (breaking changes)
    sawt-agent.js             ← Latest patch (auto-updated)
    sawt-agent.min.js
    sawt-agent.iife.js
  v1.2/                       ← Minor version pin
    sawt-agent.js
  v1.2.5/                     ← Exact version pin
    sawt-agent.js

Cache-Control: public, max-age=31536000, immutable   (versioned)
Cache-Control: public, max-age=3600, stale-while-revalidate=86400  (latest)
```

### Preloading for Faster First Interaction

```html
<!-- In <head> — preconnect and preload -->
<link rel="preconnect" href="https://cdn.sawt.ai">
<link rel="preload" href="https://cdn.sawt.ai/widget/v1/sawt-agent.js" as="script">

<!-- Optional: preconnect to API for faster WebSocket handshake -->
<link rel="preconnect" href="https://api.sawt.ai">
```

### Subresource Integrity

```html
<script
  src="https://cdn.sawt.ai/widget/v1.2.5/sawt-agent.js"
  integrity="sha384-abc123..."
  crossorigin="anonymous"
  defer
></script>
```

### Tree-Shaking for npm Package

```typescript
// Package exports map — enables tree-shaking per framework
{
  "exports": {
    ".":          { "import": "./dist/core.esm.js",   "require": "./dist/core.cjs.js" },
    "./react":    { "import": "./dist/react.esm.js"  },
    "./vue":      { "import": "./dist/vue.esm.js"    },
    "./angular":  { "import": "./dist/angular.esm.js"}
  },
  "sideEffects": false
}
```

---

## 11. Security

- **No API key in frontend**: Only signed session tokens with TTL
- **Shadow DOM**: Widget CSS cannot be hijacked by host page styles
- **CSP**: Widget scripts served from dedicated `cdn.sawt.ai` subdomain with immutable hashes
- **Audio**: Microphone stream never sent to host page; only agent transcript available via Events API
- **postMessage**: Origin validation enforced for iframe variant
- **Session isolation**: Each widget session scoped to one agent; no cross-agent data bleed

---

*Last updated: 2026-03-12 | Sawt AI Platform Docs*
