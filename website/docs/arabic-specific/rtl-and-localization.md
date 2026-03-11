---
sidebar_position: 2
title: "RTL & Localization"
---

# RTL and Localization Guide — Sawt AI

## Overview

Sawt AI is an Arabic-first platform. Every interface, API response, and documentation artifact must support right-to-left text layout, Arabic typography, locale-aware formatting, and GCC legal compliance. This guide is the canonical reference for all frontend and content teams.

---

## 1. RTL Implementation

### Document Direction

Always set direction at the HTML root level, not just on containers:

```html
<html lang="ar" dir="rtl">
```

For English pages:

```html
<html lang="en" dir="ltr">
```

When the user switches languages, update both attributes dynamically:

```typescript
function applyLocale(locale: string) {
  const dir = locale.startsWith('ar') ? 'rtl' : 'ltr';
  document.documentElement.setAttribute('lang', locale);
  document.documentElement.setAttribute('dir', dir);
}
```

### CSS Logical Properties

Never use physical directional properties (`left`, `right`, `margin-left`, `padding-right`) in shared components. Always use **CSS logical properties**:

| Physical (avoid) | Logical (use) | Meaning |
|---|---|---|
| `margin-left` | `margin-inline-start` | Before the text |
| `margin-right` | `margin-inline-end` | After the text |
| `padding-left` | `padding-inline-start` | Inner space before text |
| `padding-right` | `padding-inline-end` | Inner space after text |
| `border-left` | `border-inline-start` | Leading border |
| `border-right` | `border-inline-end` | Trailing border |
| `left: 0` | `inset-inline-start: 0` | Positioned at text start |
| `right: 0` | `inset-inline-end: 0` | Positioned at text end |
| `text-align: left` | `text-align: start` | Aligns with text direction |
| `text-align: right` | `text-align: end` | Opposite of text direction |
| `float: left` | `float: inline-start` | Floats to text start |

### Tailwind RTL Plugin

```javascript
// tailwind.config.ts
import type { Config } from 'tailwindcss';

const config: Config = {
  plugins: [require('tailwindcss-rtl')],
};
```

This provides utility classes like `ps-4` (padding-inline-start), `ms-auto` (margin-inline-start: auto), `pe-2` (padding-inline-end), usable directly in JSX without manual RTL overrides.

Additionally, use Tailwind's built-in `rtl:` variant for exceptions:

```html
<!-- Icon that needs to flip in RTL -->
<ChevronRightIcon className="rtl:scale-x-[-1]" />

<!-- Slide-in animation from correct side -->
<div className="ltr:translate-x-full rtl:-translate-x-full transition-transform">
```

### Bidirectional Text (Bidi)

Mixed Arabic + English content requires careful Unicode Bidi handling:

```tsx
// Paragraph with mixed content — use dir="auto" for automatic detection
<p dir="auto">
  استخدم <code dir="ltr">gpt-4o</code> لتشغيل وكيلك الذكي
</p>

// Inline code, URLs, numbers — always wrap with dir="ltr"
<span dir="ltr" className="font-mono">api.sawt.ai</span>

// User-generated content — always dir="auto"
<div dir="auto" className="text-sm">{userMessage}</div>
```

**Unicode control characters** (use sparingly; prefer explicit `dir` attributes):
- `\u200F` RLM — Right-to-Left Mark
- `\u200E` LRM — Left-to-Right Mark
- These are useful when wrapping with HTML elements is not possible

---

## 2. Component Mirroring

Components with directional semantics must mirror in RTL. Follow this checklist:

### Navigation and Layout

| Component | LTR State | RTL State |
|---|---|---|
| Sidebar | Anchored left | Anchored right |
| Back button icon | `←` | `→` |
| Breadcrumb separator | `Home › Pages › Item` | `Item ‹ Pages ‹ Home` |
| Expand/collapse chevron | `›` (expand right) | `‹` (expand left) |
| Pagination | `‹ Prev  1 2 3  Next ›` | `› Next  3 2 1  Prev ‹` |
| Dropdown menu | Opens below-right | Opens below-left |
| Tooltip | Appears to the right | Appears to the left |
| Notification toast | Slides in from right | Slides in from left |

### Form Controls

| Component | RTL Behavior |
|---|---|
| Text input | Right-aligned placeholder and value by default |
| Numeric input | Left-to-right digit entry (numbers always LTR) |
| Slider | Track fills from right (max) to left (min) |
| Progress bar | Fills from right to left |
| Checkbox | Label appears to the right of checkbox |
| Radio | Label appears to the right of radio button |
| Select dropdown | Checkmark on the left side of selected item |
| Date picker calendar | Days flow right to left within week row |

### Icons with Directional Meaning

Flip horizontally using `rtl:scale-x-[-1]` or `transform: scaleX(-1)`:

- `→` `←` Send / Back arrows
- `›` `‹` Chevrons
- `↩` Reply arrow
- Folder open (tab on right → tab on left)
- Audio waveform animation direction

Do **not** flip:
- Play / Pause buttons (universal)
- Logos
- Maps / geographic icons
- Checkmarks
- Warning / info icons (non-directional)

---

## 3. Typography

### Arabic Font Selection

| Font | Use Case | Google Fonts | Notes |
|---|---|---|---|
| **Noto Sans Arabic** | Body text, UI | ✅ | Best Unicode coverage, clean rendering |
| **Cairo** | Headings, marketing | ✅ | Modern, geometric, high impact |
| **Tajawal** | Data-dense UI | ✅ | Compact, readable at small sizes |
| **Amiri** | Formal / literary content | ✅ | Traditional Naskh style |
| **IBM Plex Arabic** | Code-adjacent / technical | ✅ | Pairs well with IBM Plex Mono |

```typescript
// app/layout.tsx (Next.js)
import { Cairo, Noto_Sans_Arabic, Inter } from 'next/font/google';

const arabic = Noto_Sans_Arabic({
  subsets: ['arabic'],
  variable: '--font-arabic',
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const heading = Cairo({
  subsets: ['arabic', 'latin'],
  variable: '--font-heading',
  display: 'swap',
});

const latin = Inter({ subsets: ['latin'], variable: '--font-latin' });
```

### Font Sizing Considerations

Arabic text rendered at the same `font-size` as Latin text often appears **smaller visually** due to the lower x-height of Arabic letters. Apply a scale correction:

```css
:root { --font-size-base: 15px; }          /* Latin baseline */

[dir="rtl"] {
  font-size: calc(var(--font-size-base) * 1.1);  /* +10% for Arabic readability */
}
```

### Line Height and Spacing

Arabic script with diacritics (tashkeel) requires more vertical space:

```css
[dir="rtl"] p, [dir="rtl"] li {
  line-height: 1.9;          /* vs 1.5 for Latin */
  letter-spacing: 0;         /* Never add letter-spacing to Arabic */
}
```

**Never** add `letter-spacing` to Arabic text — connected Arabic letters break apart visually.

---

## 4. Locale Handling

### i18next Configuration

```typescript
// i18n/config.ts
import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

i18n
  .use(LanguageDetector)
  .init({
    supportedLngs: ['ar', 'ar-SA', 'ar-AE', 'ar-EG', 'ar-LB', 'en', 'en-US'],
    fallbackLng: {
      'ar-SA': ['ar', 'en'],
      'ar-AE': ['ar', 'en'],
      'ar-EG': ['ar', 'en'],
      'ar-LB': ['ar', 'en'],
      default: ['ar', 'en'],
    },
    defaultNS: 'common',
    detection: {
      order: ['querystring', 'cookie', 'localStorage', 'navigator', 'htmlTag'],
      caches: ['localStorage', 'cookie'],
      lookupQuerystring: 'lang',
      lookupCookie: 'sawt_locale',
    },
    interpolation: { escapeValue: false },
  });
```

### Locale Detection Priority

```
1. URL query param:     ?lang=ar-SA
2. User account preference (from API)
3. Cookie:              sawt_locale=ar
4. localStorage:        i18nextLng
5. Browser navigator.language
6. HTML lang attribute
7. Default: ar
```

### Pluralization

Arabic has 6 plural forms (zero, one, two, few, many, other). i18next `i18next-icu` or `i18next-intervalplural-postprocessor` handles this:

```json
// locales/ar/common.json
{
  "voices_count": {
    "zero":  "لا توجد أصوات",
    "one":   "صوت واحد",
    "two":   "صوتان",
    "few":   "{{count}} أصوات",
    "many":  "{{count}} صوتاً",
    "other": "{{count}} صوت"
  }
}
```

---

## 5. Date and Time

### Gregorian (Default)

Use the browser-native `Intl.DateTimeFormat` API:

```typescript
function formatDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: 'long', day: 'numeric',
  }).format(date);
}

formatDate(new Date('2024-03-15'), 'ar-SA')  → "١٥ مارس ٢٠٢٤"
formatDate(new Date('2024-03-15'), 'en-US')  → "March 15, 2024"
```

### Hijri Calendar

Use `@js-temporal/polyfill` or the `intl-islamic-calendar` package for Hijri:

```typescript
function formatHijriDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    calendar: 'islamic-umalqura',   // Saudi standard
    year: 'numeric', month: 'long', day: 'numeric',
  }).format(date);
}

formatHijriDate(new Date('2024-03-15'), 'ar-SA')
→ "٥ رمضان ١٤٤٥ هـ"
```

Calendar display defaults to **Gregorian** for all API and analytics contexts. Hijri is offered as a secondary display for relevant Saudi-facing UI (billing dates, report ranges) only.

---

## 6. Number Formatting

### Western Arabic Numerals (Default)

Sawt AI defaults to Western Arabic (ASCII) numerals `0–9` in all technical contexts (API, code, dashboards):

```typescript
new Intl.NumberFormat('ar-SA', { useGrouping: true }).format(1250000)
// → "١٬٢٥٠٬٠٠٠"   ← Eastern Arabic numerals (browser default for ar-SA)
```

To force Western numerals:

```typescript
new Intl.NumberFormat('ar-SA-u-nu-latn').format(1250000)
// → "1,250,000"   ← Western numerals, Arabic grouping
```

### User Preference

Expose a numeral style setting in user preferences:

```
Number Style: [Western (0-9)] [Eastern (٠-٩)]
```

Default: Western (0–9) for developer-facing dashboards; Eastern for consumer-facing invoice/billing pages in Saudi locale.

### Currency Formatting

```typescript
function formatCurrency(amount: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(amount);
}

formatCurrency(1250.50, 'SAR', 'ar-SA')  → "‏١٬٢٥٠٫٥٠ ر.س."
formatCurrency(1250.50, 'AED', 'ar-AE')  → "‏١٬٢٥٠٫٥٠ د.إ."
formatCurrency(1250.50, 'USD', 'en-US')  → "$1,250.50"
```

---

## 7. GCC Compliance

### Saudi Arabia — PDPL (Personal Data Protection Law)

| Requirement | Implementation |
|---|---|
| Lawful basis for processing | Consent collected on signup; stored in consent ledger |
| Data subject rights | Self-service data export and deletion in Settings > Privacy |
| Cross-border transfer | Voice data processed in `me-south-1` (Bahrain) by default; optional Saudi-only mode |
| Data retention | Audio recordings deleted after 30 days unless user opts in to extended retention |
| Privacy notice | Arabic-language privacy policy linked in footer and consent flows |
| DPO designation | Designated Data Protection Officer contact in privacy policy |

### UAE — Federal Decree-Law No. 45 of 2021

| Requirement | Implementation |
|---|---|
| Local data processing option | UAE residents can opt for `me-central-1` (UAE) residency |
| Consent for sensitive data | Voice biometrics flagged as sensitive; explicit consent required for voice cloning |
| Security standards | ISO 27001 certification; encryption at rest (AES-256) and in transit (TLS 1.3) |

### Voice AI Specific Regulations

| Topic | Guidance |
|---|---|
| Voice cloning consent | Cloning another person's voice requires explicit documented consent. Sawt AI requires agreement to Terms of Service that prohibit unauthorized cloning. |
| AI disclosure | Agents must be disclosed as AI when directly asked (system prompt requirement). |
| Recording disclosure | Meeting recording feature requires all-participant notification banner before recording starts. |
| Biometric data | Voiceprint data treated as biometric — higher protection tier, separate consent, separate storage namespace. |

---

## 8. Cultural Considerations

### Islamic Content Sensitivity

- Default TTS voices do not recite Quran verses; a dedicated Quran recitation category exists with tajweed-trained models
- Content moderation layer flags potential disrespectful religious content before synthesis
- Avoid using voice AI for content that could be interpreted as impersonating religious scholars

### Gender-Appropriate Defaults

Arabic grammar is gendered. Agent personas should match the voice gender:
- Feminine voice → feminine grammar in system prompt (`أنا مساعدتك` not `أنا مساعدك`)
- Gender selector exposed in agent builder with grammar template suggestions
- Default to feminine voice + grammar for customer-facing agents (industry norm in GCC contact centers)

### Regional Terminology Differences

| Concept | Saudi (ar-SA) | UAE (ar-AE) | Egyptian (ar-EG) |
|---|---|---|---|
| Mobile phone | جوال | موبايل | موبايل / تليفون |
| Now | الحين | الحين | دلوقتي |
| Store | محل | محل / دكان | محل |
| ID Number | رقم الهوية | رقم الهوية | رقم القومي |
| Currency | ريال | درهم | جنيه |

The voice agent system prompt should use locale-appropriate terminology matching the user's detected region.

### Formal vs. Informal Register

| Context | Register | Example |
|---|---|---|
| Banking / Finance | Formal MSA | حضرتك / سعادتكم |
| E-commerce support | Semi-formal | أنت / حضرتك |
| Casual consumer app | Informal dialect | أنت / يا صديقي |
| IVR system | Formal MSA | يرجى اختيار... |

Expose register selection in the agent builder UI with pre-built prompt templates per register level.

---

*Last updated: 2026-03-12 | Sawt AI Platform Docs*
