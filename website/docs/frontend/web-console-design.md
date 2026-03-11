---
sidebar_position: 1
title: "Web Console Design"
---

# Web Console Design — Sawt AI

## Overview

The Sawt AI web console is the primary interface for developers, content creators, and enterprise users to access all platform capabilities. It is built with **Next.js 14+ App Router**, **TypeScript**, **Tailwind CSS**, and **shadcn/ui**, with first-class support for Arabic RTL layouts and real-time voice interactions.

---

## 1. Architecture

### Application Architecture Diagram

```mermaid
graph TD
  subgraph Browser
    A[Next.js App Router] --> B[Server Components]
    A --> C[Client Components]
    B --> D[RSC Payload / Streaming]
    C --> E[Zustand Store]
    C --> F[React Query / TanStack]
    C --> G[WebSocket Client]
    C --> H[LiveKit SDK]
    C --> I[Web Audio API]
  end

  subgraph Next.js Server
    J[App Router Routes] --> K[Server Actions]
    J --> L[Route Handlers /api/*]
    K --> M[WorkOS Auth Middleware]
    L --> M
  end

  subgraph External APIs
    N[Sawt AI REST API]
    O[Sawt AI WebSocket API]
    P[WorkOS SSO]
    Q[LiveKit Cloud]
    R[Stripe Billing]
  end

  F --> L
  L --> N
  G --> O
  H --> Q
  M --> P
  B --> J
  C --> J
```

### Rendering Strategy

| Route | Rendering | Rationale |
|---|---|---|
| `/dashboard` | Server Component + Client Islands | Auth-gated, personalized data |
| `/playground/tts` | Client Component | Real-time audio playback |
| `/playground/stt` | Client Component | MediaRecorder + streaming |
| `/voices` | SSR + Client Hydration | SEO + dynamic filters |
| `/voices/[id]` | SSR | Voice detail, shareable |
| `/agents` | Client Component | Heavy interactivity |
| `/meetings` | Client Component | LiveKit WebRTC |
| `/docs/*` | Static Generation (ISR) | Public docs, cacheable |
| `/billing` | Server Component | Sensitive, no client caching |
| `/settings` | Server Component + Client | Mixed sensitive/interactive |

### State Management

```
Zustand Store (client-global state)
├── authStore        – current user, workspace, token
├── voiceStore       – selected voice, voice list cache
├── audioStore       – playback state, queue, waveform data
├── agentStore       – active agent session, conversation history
├── meetingStore     – room state, participants, track state
└── uiStore          – sidebar open, locale, theme, dir (ltr/rtl)

React Query (server state / caching)
├── voices           – paginated voice library
├── projects         – user projects list
├── usageStats       – credit usage, API metrics
├── invoices         – billing history
└── apiKeys          – key list (no secret values)
```

---

## 2. Page Structure

### Route Map

```
app/
├── (auth)/
│   ├── login/                  → WorkOS SSO entry
│   ├── callback/               → WorkOS OAuth callback
│   └── logout/
├── (console)/                  → Protected layout with sidebar
│   ├── dashboard/              → Usage overview, quick actions
│   ├── playground/
│   │   ├── tts/                → Speech Synthesis interactive demo
│   │   └── stt/                → Speech-to-Text demo
│   ├── voices/
│   │   ├── page.tsx            → Public voice library browse
│   │   ├── [voiceId]/          → Voice detail + demo
│   │   └── my-voices/          → Cloned / custom voices
│   ├── agents/
│   │   ├── page.tsx            → Agent list
│   │   ├── new/                → Agent builder wizard
│   │   ├── [agentId]/
│   │   │   ├── edit/           → Edit agent config
│   │   │   ├── test/           → Live test console
│   │   │   └── analytics/      → Per-agent metrics
│   ├── meetings/
│   │   ├── page.tsx            → Meeting rooms list
│   │   ├── new/                → Create meeting room
│   │   └── [roomId]/           → Active meeting (LiveKit)
│   ├── dubbing/
│   │   ├── page.tsx            → Dubbing projects
│   │   └── [projectId]/        → Dubbing editor
│   ├── projects/               → Project organizer
│   ├── api-keys/               → Key management
│   ├── usage/                  → Detailed usage analytics
│   ├── billing/                → Subscription + invoices
│   ├── workspace/              → Team management, SSO config
│   └── settings/               → User preferences, notifications
└── (public)/
    ├── page.tsx                → Marketing home
    └── docs/[[...slug]]/       → MDX documentation (ISR)
```

### Page Descriptions

**Dashboard** — Credit balance, recent API activity sparkline, quick-launch cards (TTS, STT, Agent, Meeting), announcements, onboarding checklist for new users.

**TTS Playground** — Full-featured interactive TTS: text area (Arabic/English), voice picker with preview, language/dialect selector, speed/pitch/stability sliders, SSML toggle, one-click generation, audio player with download, code snippet panel (cURL / Python / Node.js / Arabic comments).

**Voice Library** — Paginated grid of system voices with filter by language, dialect (MSA, Gulf, Egyptian, Levantine, Maghrebi), gender, use case (news, narration, IVR). Audio preview on hover. Favorite and clone actions.

**My Voices** — User-created and cloned voices, instant voice clone upload, training status indicator, per-voice usage stats.

**Agents** — List view with status badges (active, draft, archived). Builder wizard: name + persona, voice assignment, LLM config, tool integrations, escalation rules. Test console: live chat UI with audio. Monitor: session logs, latency graph, CSAT.

**Meeting Rooms** — LiveKit-powered rooms. Create with agent pre-joined. Join via link. Participant tiles, mute/unmute, screen share (future), recording toggle, AI summary on end.

**Dubbing** — Upload video/audio, detect source language, assign target language + voice, review waveform alignment, export.

**API Keys** — Create, name, scope (read / write / admin), copy (masked), revoke, usage per key.

**Usage** — Daily/monthly charts for TTS characters, STT minutes, Agent sessions, Meeting minutes. Export CSV. Per-model breakdown.

**Billing** — Current plan, credit balance, auto-recharge settings, invoices list, payment method, upgrade CTA.

**Workspace** — Invite members, roles (owner / admin / developer / viewer), SSO configuration, audit log.

---

## 3. Component Architecture

### Design System

Sawt AI extends **shadcn/ui** with:
- Arabic-first color palette (warm neutrals, gold accent `#C9A84C`, teal primary `#0E7490`)
- RTL-aware variants for all layout components
- Custom `dir` prop propagated via React context
- Noto Sans Arabic + Inter variable fonts loaded via `next/font`

```
components/
├── ui/                         → shadcn/ui base (Button, Input, Dialog…)
├── layout/
│   ├── AppShell.tsx            → Sidebar + topbar wrapper, handles RTL
│   ├── Sidebar.tsx             → Collapsible nav, RTL mirrored icons
│   ├── Topbar.tsx              → Workspace switcher, credits pill, user menu
│   └── PageHeader.tsx          → Title, breadcrumb, action slot
├── audio/
│   ├── AudioPlayer.tsx         → Waveform (WaveSurfer.js), play/pause/seek
│   ├── AudioRecorder.tsx       → MediaRecorder UI, level meter, timer
│   ├── StreamingPlayer.tsx     → Chunk buffer + progressive playback
│   └── WaveformVisualizer.tsx  → Real-time canvas analyzer
├── voice/
│   ├── VoiceCard.tsx           → Grid card with preview button
│   ├── VoiceSelector.tsx       → Combobox with search + dialect filter
│   ├── VoicePreviewButton.tsx  → Inline play/stop toggle
│   └── DialectBadge.tsx        → MSA / Gulf / Egyptian etc.
├── agent/
│   ├── ConversationUI.tsx      → Chat bubbles with audio toggle
│   ├── AgentStatusBadge.tsx    → Online / Busy / Offline
│   ├── AgentBuilder/           → Multi-step wizard components
│   └── AgentTestConsole.tsx    → Embedded test chat + metrics
├── credits/
│   ├── CreditPill.tsx          → Balance in topbar, color-coded
│   ├── CreditUsageBar.tsx      → Monthly usage progress bar
│   └── CreditAlert.tsx         → Low-balance toast trigger
├── code/
│   ├── CodeSnippet.tsx         → Syntax-highlighted, copy button
│   └── LanguageTabs.tsx        → cURL / Python / Node / PHP tabs
├── meeting/
│   ├── ParticipantTile.tsx     → Video/audio tile, name, mute indicator
│   ├── RoomControls.tsx        → Mute, camera, leave, record
│   └── TranscriptionFeed.tsx   → Live transcript scroll
└── shared/
    ├── RTLProvider.tsx         → dir context + Tailwind RTL class injection
    ├── LocaleToggle.tsx        → AR / EN switcher
    ├── EmptyState.tsx          → Illustrated empty states
    ├── SkeletonCard.tsx        → Loading skeletons
    └── ConfirmDialog.tsx       → Delete/destructive action guard
```

---

## 4. RTL Support

### Strategy

```tsx
// RTLProvider.tsx
const RTLContext = createContext<{ dir: 'rtl' | 'ltr' }>({ dir: 'rtl' });

export function RTLProvider({ children }: { children: React.ReactNode }) {
  const { locale } = useLocale();
  const dir = locale.startsWith('ar') ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.setAttribute('dir', dir);
    document.documentElement.setAttribute('lang', locale);
  }, [dir, locale]);

  return <RTLContext.Provider value={{ dir }}>{children}</RTLContext.Provider>;
}
```

### CSS Logical Properties

Always use logical properties to avoid explicit RTL overrides:

```css
/* Correct — works in both LTR and RTL */
.nav-item    { padding-inline-start: 1rem; }
.breadcrumb  { margin-inline-end: 0.5rem; }
.tooltip     { inset-inline-start: 0; }

/* Avoid — breaks RTL */
.nav-item    { padding-left: 1rem; }
```

### Tailwind RTL Plugin

```js
// tailwind.config.ts
plugins: [require('tailwindcss-rtl')]

// Usage in components
<div className="ps-4 pe-2 ms-auto me-4">
  {/* ps = padding-inline-start, me = margin-inline-end */}
</div>
```

### Bidirectional Text

```tsx
// Mixed Arabic + English text — use unicode-bidi + dir per segment
<p dir="auto" className="text-start">
  استخدم <span dir="ltr" className="font-mono">gpt-4o</span> في وكيلك
</p>
```

### Component Mirroring

Components with directional meaning flip horizontally in RTL:

| Component | RTL Behavior |
|---|---|
| Sidebar | Right side, icons mirror |
| Breadcrumb separator `›` | Becomes `‹` |
| Slider track fill | Fills right-to-left |
| Progress bar | Grows right-to-left |
| Chevron / arrow icons | `scale-x: -1` via `rtl:scale-x-[-1]` |
| Pagination prev/next | Swapped |
| Toast notifications | Slide from left |

---

## 5. Audio Integration

### Web Audio API — Playback

```typescript
class SawtAudioPlayer {
  private context: AudioContext;
  private analyser: AnalyserNode;
  private source?: AudioBufferSourceNode;

  async playChunk(chunk: ArrayBuffer) {
    const buffer = await this.context.decodeAudioData(chunk);
    this.source = this.context.createBufferSource();
    this.source.buffer = buffer;
    this.source.connect(this.analyser);
    this.analyser.connect(this.context.destination);
    this.source.start();
  }

  getFrequencyData(): Uint8Array {
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    return data;
  }
}
```

### MediaRecorder — STT Input

```typescript
async function startRecording(onChunk: (blob: Blob) => void) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
  recorder.ondataavailable = (e) => e.data.size > 0 && onChunk(e.data);
  recorder.start(250); // 250ms timeslices for streaming
  return recorder;
}
```

### WebSocket — Streaming TTS/STT

```typescript
const ws = new WebSocket(`wss://api.sawt.ai/v1/tts/stream?token=${jwt}`);
ws.binaryType = 'arraybuffer';
ws.onopen = () => ws.send(JSON.stringify({ text, voice_id, model }));
ws.onmessage = (e) => {
  if (e.data instanceof ArrayBuffer) player.playChunk(e.data);
  else handleMetadataFrame(JSON.parse(e.data));
};
```

### LiveKit — Agents and Meetings

```typescript
import { Room, RoomEvent, RemoteTrack, Track } from 'livekit-client';

const room = new Room({ adaptiveStream: true, dynacast: true });
await room.connect(livekitUrl, participantToken);

room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
  if (track.kind === Track.Kind.Audio) {
    const audioEl = track.attach();
    document.body.appendChild(audioEl);
  }
});
```

---

## 6. Authentication

### WorkOS Integration

```typescript
// middleware.ts
import { withAuth } from '@workos-inc/authkit-nextjs';

export default withAuth({
  redirectUri: '/auth/callback',
  cookiePassword: process.env.SESSION_SECRET!,
});

export const config = { matcher: ['/dashboard/:path*', '/playground/:path*'] };
```

### Session Management

- HTTP-only cookie with session token (WorkOS managed)
- Server Components read session via `getSession()` — no client JS exposure
- API Route Handlers exchange session for short-lived Sawt AI JWT
- API keys shown once on creation; stored hashed; display masked (`sk-...xxxx`)

### API Key Display

```tsx
function ApiKeyReveal({ keyId }: { keyId: string }) {
  const [revealed, setRevealed] = useState(false);
  const { data: secret } = useQuery({
    queryKey: ['apiKey', keyId, 'reveal'],
    queryFn: () => fetchKeyReveal(keyId),
    enabled: revealed,
    staleTime: 0,       // never cache secret
    gcTime: 30_000,     // purge from memory after 30s
  });

  return (
    <div className="flex items-center gap-2 font-mono text-sm">
      <span>{revealed ? secret : 'sk-••••••••••••••••'}</span>
      <Button size="sm" onClick={() => setRevealed(true)}>Reveal</Button>
      <CopyButton value={secret ?? ''} disabled={!revealed} />
    </div>
  );
}
```

---

## 7. Real-time Features

### Live Transcription Feed

```tsx
function TranscriptionFeed({ sessionId }: { sessionId: string }) {
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);

  useEffect(() => {
    const ws = new WebSocket(`/api/sessions/${sessionId}/transcript`);
    ws.onmessage = (e) => {
      const seg: TranscriptSegment = JSON.parse(e.data);
      setSegments(prev =>
        seg.is_final
          ? [...prev.filter(s => s.id !== seg.id), seg]
          : [...prev.filter(s => s.id !== seg.id), seg]
      );
    };
    return () => ws.close();
  }, [sessionId]);

  return (
    <div dir="rtl" className="overflow-y-auto space-y-1 text-sm font-arabic">
      {segments.map(s => (
        <p key={s.id} className={s.is_final ? 'text-foreground' : 'text-muted-foreground italic'}>
          {s.text}
        </p>
      ))}
    </div>
  );
}
```

### Agent Conversation UI

- User turns: right-aligned bubbles (RTL: left-aligned), microphone input
- Agent turns: left-aligned (RTL: right-aligned), animated waveform during speech
- Interrupt capability: user can speak mid-agent playback (VAD-based)
- Latency watermark: displayed per turn (TTFB for agent response)

### Meeting Room Participant View

- Speaker detection highlights active tile
- Participant names displayed in original language (Arabic if Arabic-speaking)
- Muted / speaking / connection quality indicators
- AI agent participant has distinct avatar badge

---

## 8. Responsive Design

### Breakpoints (Tailwind defaults)

| Breakpoint | Width | Layout Changes |
|---|---|---|
| `sm` | 640px | Single column, bottom nav bar |
| `md` | 768px | Sidebar collapses to icon-only |
| `lg` | 1024px | Full sidebar labels visible |
| `xl` | 1280px | Two-column content areas |
| `2xl` | 1536px | Max content width capped at 1400px |

### Mobile Considerations

- Sidebar replaced by bottom navigation bar on `< md`
- TTS Playground: stacked layout, large touch targets for record button (min 44×44px)
- Audio player docked to bottom on mobile (persistent mini-player)
- Meeting room: single large tile + scrollable participant strip
- Long Arabic text wraps correctly with `word-break: break-word` and proper `hyphens: auto` locale

---

## 9. Internationalization

### i18next Setup

```typescript
// i18n/config.ts
export const i18nConfig = {
  defaultLocale: 'ar',
  locales: ['ar', 'ar-SA', 'ar-AE', 'ar-EG', 'en', 'en-US'],
  fallbackLng: { 'ar-SA': ['ar'], 'ar-AE': ['ar'], 'ar-EG': ['ar'], default: ['ar', 'en'] },
  ns: ['common', 'voices', 'agents', 'billing', 'errors'],
  defaultNS: 'common',
};
```

### Translation File Structure

```
public/locales/
├── ar/
│   ├── common.json        → Nav, buttons, shared UI
│   ├── voices.json        → Voice library strings
│   ├── agents.json        → Agent builder labels
│   └── billing.json       → Plan names, pricing
└── en/
    └── ...
```

### RTL/LTR Switching

Locale change triggers:
1. Update `i18next` language
2. Update `uiStore.dir` in Zustand
3. `RTLProvider` effect sets `document.dir` and `document.lang`
4. Tailwind RTL classes activated automatically via `[dir="rtl"]` selector

---

## 10. Performance

### Server-Side Rendering

- All authenticated pages use React Server Components for initial data fetch
- No client-side waterfall: session + initial data loaded in one server render pass
- Streaming HTML via React Suspense + Next.js `loading.tsx` skeletons

### Static Generation

- `/docs/**` — ISR with 1-hour revalidation
- `/voices` public catalog — ISR with 15-minute revalidation
- Marketing pages — fully static

### Code Splitting

```typescript
// Heavy components lazy-loaded
const WaveSurfer      = dynamic(() => import('@/components/audio/AudioPlayer'), { ssr: false });
const LiveKitRoom     = dynamic(() => import('@/components/meeting/RoomView'),  { ssr: false });
const MonacoEditor    = dynamic(() => import('@/components/code/SSMLEditor'),   { ssr: false });
const DubbingTimeline = dynamic(() => import('@/components/dubbing/Timeline'),  { ssr: false });
```

### Asset Optimization

- `next/image` for all voice avatars and illustrations
- Arabic fonts subset to Unicode Arabic block (U+0600–U+06FF) — reduces from 400KB to ~80KB
- Route prefetching on hover for primary nav items
- Service Worker caches voice preview audio segments (Workbox)

---

## 11. Key Page Wireframes

### Dashboard

```
┌─────────────────────────────────────────────────────────────┐
│  [≡]  Sawt AI          [Workspace ▾]     [⚡ 8,420 cr] [👤] │
├──────────┬──────────────────────────────────────────────────┤
│          │  مرحباً، أحمد                                    │
│ Dashboard│                                                   │
│ Playground  ┌──────────┐ ┌──────────┐ ┌──────────┐         │
│ Voices   │  │ TTS      │ │ STT      │ │ Agent    │         │
│ Agents   │  │ تجربة    │ │ تجربة    │ │ تجربة    │         │
│ Meetings │  │ الكلام   │ │ النص     │ │ ذكي      │         │
│ Dubbing  │  └──────────┘ └──────────┘ └──────────┘         │
│ Projects │                                                   │
│ ──────── │  Usage This Month                                 │
│ API Keys │  TTS  ████████████░░░░  124,300 / 200,000 chars  │
│ Usage    │  STT  ████░░░░░░░░░░░░   42 / 300 min            │
│ Billing  │  Agent ██░░░░░░░░░░░░░   18 / 100 sessions       │
│ Settings │                                                   │
│          │  Recent Activity                                  │
│          │  [Voice clone "Rania" created — 2h ago]          │
│          │  [Agent "Customer Support" — 156 sessions today]  │
└──────────┴──────────────────────────────────────────────────┘
```

### TTS Playground

```
┌─────────────────────────────────────────────────────────────┐
│  Speech Synthesis Playground  /  ملعب تحويل النص إلى كلام   │
├──────────────────────────┬──────────────────────────────────┤
│  Voice                   │  Text Input                      │
│  [🔊 Rania — Gulf ▾]     │  ┌────────────────────────────┐ │
│                          │  │ أهلاً وسهلاً بكم في منصة   │ │
│  Language                │  │ صوت للذكاء الاصطناعي...     │ │
│  [Arabic — Gulf ▾]       │  │                            │ │
│                          │  └────────────────────────────┘ │
│  Stability   [──●──]     │  [SSML]  1,240 chars            │
│  Speed       [────●]     │                                  │
│  Pitch       [●────]     │  ┌────────────────────────────┐ │
│                          │  │  ▶ ──────────────  0:04    │ │
│  [▶ Generate]            │  └────────────────────────────┘ │
│  [⬇ Download]            │                                  │
│                          │  Code Snippet                    │
│                          │  [cURL] [Python] [Node] [PHP]    │
│                          │  ┌────────────────────────────┐ │
│                          │  │ curl -X POST \             │ │
│                          │  │  https://api.sawt.ai/...   │ │
│                          │  └────────────────────────────┘ │
└──────────────────────────┴──────────────────────────────────┘
```

### Agent Builder

```
┌─────────────────────────────────────────────────────────────┐
│  New Agent  ●─────●─────○─────○  Step 2 of 4: Voice & LLM  │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  Agent Voice                     LLM Configuration         │
│  ┌───────────────────────────┐   ┌─────────────────────┐   │
│  │ [🔊 Rania — Gulf ▾]       │   │ Provider [OpenAI ▾] │   │
│  │ [▶ Preview]               │   │ Model  [gpt-4o   ▾] │   │
│  └───────────────────────────┘   │ Temp   [──●──] 0.7  │   │
│                                  └─────────────────────┘   │
│  Persona (System Prompt)                                    │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ أنت مساعد خدمة عملاء لشركة... [Arabic text area]   │   │
│  │                                                     │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  Language Detection:  [Auto ▾]                             │
│  Fallback to:         [Human Agent ▾]                      │
│                                                             │
│              [← Back]                    [Next →]          │
└─────────────────────────────────────────────────────────────┘
```

### Meeting Room

```
┌─────────────────────────────────────────────────────────────┐
│  📹 غرفة الاجتماع: دعم العملاء          ● LIVE   00:12:34  │
├───────────────────────────────────────┬─────────────────────┤
│                                       │ المشاركون (3)       │
│  ┌───────────────────────────────┐    │ ┌─────────────────┐ │
│  │                               │    │ │ 🤖 Rania (AI)   │ │
│  │         Rania (AI Agent)      │    │ │ ████▓░░ Speaking│ │
│  │         🎙 Speaking...        │    │ └─────────────────┘ │
│  │                               │    │ ┌─────────────────┐ │
│  └───────────────────────────────┘    │ │ 👤 Ahmed        │ │
│                                       │ │ 🔇 Muted        │ │
│  Live Transcript                      │ └─────────────────┘ │
│  ┌───────────────────────────────┐    │ ┌─────────────────┐ │
│  │ Rania: كيف يمكنني مساعدتك؟   │    │ │ 👤 Sara         │ │
│  │ Ahmed: أريد الاستفسار عن...  │    │ │ 🎙 Active       │ │
│  └───────────────────────────────┘    │ └─────────────────┘ │
│                                       │                     │
├───────────────────────────────────────┴─────────────────────┤
│   [🎙 Mute]  [📷 Camera]  [📋 Transcript]  [⏺ Record] [✕] │
└─────────────────────────────────────────────────────────────┘
```

---

## 12. Security Considerations

- **CSP**: `script-src 'self'`; LiveKit and Stripe loaded via strict allow-list
- **API secrets**: Never exposed to client; server actions proxy all secret calls
- **Audio data**: Microphone stream processed locally; only encoded chunks sent to API
- **CORS**: Console domain allow-listed on API gateway
- **Rate limiting**: UI enforces debounce on TTS generation (500ms) and shows remaining quota

---

*Last updated: 2026-03-12 | Sawt AI Platform Docs*
