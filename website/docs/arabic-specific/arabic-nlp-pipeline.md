---
sidebar_position: 1
title: "Arabic NLP Pipeline"
---

# Arabic NLP Pipeline for Voice AI — Sawt AI

## Overview

Arabic presents unique linguistic challenges for voice AI systems. Unlike Indo-European languages, Arabic is highly agglutinative, morphologically complex, written right-to-left, and encompasses dozens of spoken dialects that diverge significantly from the written standard. This document details every stage of the Arabic NLP pipeline used in Sawt AI's TTS, STT, and Agent systems.

---

## 1. Arabic Language Challenges

### Writing System

| Challenge | Description | Impact on TTS |
|---|---|---|
| Right-to-left script | Unicode bidi algorithm required | Text segmentation, display |
| No capitalization | Cannot use capitals as sentence/name cues | Named entity detection harder |
| Connected script | Letters change form based on position | Tokenization edge cases |
| Diacritics (tashkeel) | Short vowels usually omitted | Major pronunciation ambiguity |
| Hamza variants | ء أ إ آ ؤ ئ — six forms | Must normalize before G2P |
| Ta marbuta | ة can be /a/ or /at/ | Context-dependent pronunciation |

### Morphological Complexity

Arabic words can encode subject, object, tense, gender, number, definiteness, and prepositions within a single surface form:

```
وَسَيَتَعَلَّمُونَهَا
wa-sa-yata-ʕallam-ū-na-hā
"and they will learn it (fem.)"
```

One token can correspond to 4–7 English words, which affects TTS prosody modeling significantly.

### Dialect Diversity

```
MSA:      هل يمكنني مساعدتك؟     (Formal written standard)
Gulf:     قدر ساعدك؟              (Kuwait / UAE / Saudi spoken)
Egyptian: ممكن أساعدك؟            (Egypt / Sudan spoken)
Levantine:  بقدر ساعدك؟           (Lebanon / Syria / Jordan)
Maghrebi: واش نعاونك؟             (Morocco / Algeria)
```

All five represent "Can I help you?" — a single intent, five very different phoneme sequences.

### Arabizi (Latin-Script Arabic)

Used heavily in informal digital communication:

```
Arabizi:  ana mabsoot kteer        (أنا مبسوط كتير — "I am very happy" — Levantine)
Arabizi:  3aref el maw9oo3?        (عارف الموضوع؟ — "Do you know the topic?")
```

Numerals substitute phonemes: `3=ع`, `2=ء/أ`, `7=ح`, `6=ط`, `5=خ`, `9=ق`

---

## 2. Text Preprocessing Pipeline

```mermaid
flowchart TD
  A[Raw Input Text] --> B[Unicode Normalization\nNFKC + Arabic-specific rules]
  B --> C{Arabizi\nDetected?}
  C -- Yes --> D[Arabizi Transliteration\nLatin → Arabic script]
  C -- No --> E[Script Validation\nReject/flag non-Arabic non-ASCII]
  D --> F[Language / Dialect Detection\nMSA vs Gulf vs Egyptian vs…]
  E --> F
  F --> G{Diacritics\nPresent?}
  G -- No --> H[Diacritization\nTashkeel Restoration Model]
  G -- Yes --> I[Diacritics Validation\ncorrect inconsistencies]
  H --> J[Text Normalization\nnumbers · dates · abbrev. · URLs · emoji]
  I --> J
  J --> K[Tokenization\nmorpheme-aware]
  K --> L[G2P\nGrapheme-to-Phoneme]
  L --> M[Phoneme Sequence\nto TTS Acoustic Model]
```

### Stage Details

| Stage | Input | Output | Latency Target |
|---|---|---|---|
| Unicode normalization | Raw string | NFKC-normalized Arabic string | < 1 ms |
| Arabizi detection | String | Boolean + confidence | < 5 ms |
| Arabizi transliteration | Latin-Arabic | Arabic script | < 20 ms |
| Dialect detection | Arabic string | Dialect label + confidence | < 30 ms |
| Diacritization | Undiacritized text | Fully diacritized text | < 100 ms |
| Text normalization | Raw Arabic | Clean normalized Arabic | < 10 ms |
| G2P | Diacritized Arabic | IPA / SAMPA phoneme string | < 20 ms |
| **Pipeline total** | | | **< 200 ms** |

---

## 3. Diacritization (Tashkeel Restoration)

### Why It Matters

Arabic diacritics (harakat) are short vowel marks that are typically omitted in written text but are critical for correct pronunciation. Without them, the same sequence of letters can have multiple valid readings:

```
كَتَبَ  kataba  "he wrote"    (past tense)
كُتُب  kutub   "books"        (plural noun)
Both written as: كتب
```

Incorrect diacritization = wrong pronunciation = confused listeners.

### Diacritization Model

```
Architecture: Transformer-based sequence labeler
Training data: Tashkeela corpus + custom crawled MSA + dialect data
Input:  undiacritized Arabic text (characters)
Output: each character paired with 0 or 1 diacritic from:
        { َ فتحة, ُ ضمة, ِ كسرة, ً تنوين فتح, ٌ تنوين ضم, ٍ تنوين كسر,
          ْ سكون, ّ شدة, combinations }
```

**Model Options (ordered by preference):**

1. **Custom fine-tuned Arabic BERT** — highest accuracy (~97% DER), higher latency (~80ms)
2. **CAMeL Tools diacritizer** — open source, good MSA accuracy, limited dialect support
3. **Mishkal** — rule-based, fast, lower accuracy on names/foreign words
4. **Fallback**: Pass-through if model confidence < 0.7 (keep undiacritized, use default pronunciation rules)

### Accuracy Targets

| Dialect | Diacritic Error Rate (DER) Target |
|---|---|
| MSA | < 3% |
| Gulf | < 5% |
| Egyptian | < 6% |
| Levantine | < 8% |
| Maghrebi | < 12% |

---

## 4. Arabizi Detection and Transliteration

### Detection Algorithm

```python
def detect_arabizi(text: str) -> tuple[bool, float]:
    """
    Returns (is_arabizi, confidence)
    Detection features:
    - High ratio of ASCII characters in otherwise expected Arabic context
    - Presence of Arabizi numeral substitutions: 2, 3, 5, 6, 7, 9
    - Context: surrounded by Arabic words or Arabic-language page
    """
    ascii_ratio = sum(c.isascii() for c in text) / max(len(text), 1)
    arabizi_nums = sum(text.count(n) for n in ['2', '3', '5', '6', '7', '9', '8'])
    arabic_char_count = sum('\u0600' <= c <= '\u06FF' for c in text)

    if ascii_ratio > 0.6 and arabizi_nums > 0 and arabic_char_count < 5:
        confidence = min(0.5 + arabizi_nums * 0.1 + ascii_ratio * 0.3, 1.0)
        return True, confidence
    return False, 0.0
```

### Transliteration Rules

| Arabizi | Arabic | Phoneme |
|---|---|---|
| 2 / ' | أ / ء | Hamza |
| 3 | ع | ʕayn |
| 5 / kh | خ | kh |
| 6 | ط | emphatic t |
| 7 | ح | ħ |
| 8 | غ | ɣ |
| 9 | ق | q |
| th | ث | θ |
| sh | ش | ʃ |
| dh | ذ | ð |
| gh | غ | ɣ |
| aa / a: | ا | long a |
| oo / u: | و | long u |
| ee / i: | ي | long i |

### Code-Switching Handling

Mixed Arabic-English text is common:

```
Input:  "الـ API بتاعتنا هتدعم streaming"
Output: الـ API بتاعتنا هتدعم streaming (keep English as-is)

TTS handling:
- Arabic tokens → Arabic G2P → Arabic voice
- English tokens → English G2P → same Arabic voice (trained on code-switching)
- Language tag injected per token: [AR]الـ[/AR] [EN]API[/EN] [AR]بتاعتنا[/AR]
```

---

## 5. Dialect Detection

### Classifier Design

```mermaid
graph LR
  A[Input Text] --> B[Char n-gram Features\n1-4 grams]
  A --> C[Word n-gram Features\n1-3 grams]
  A --> D[Lexical Features\nDialect-specific vocabulary]
  B --> E[FastText Classifier\nfine-tuned on MADAR corpus]
  C --> E
  D --> E
  E --> F{Confidence > 0.6?}
  F -- Yes --> G[Dialect Label\nMSA/Gulf/Egyptian/Levantine/Maghrebi]
  F -- No --> H[Default to MSA]
```

### Dialect Labels and Routing

| Label | Coverage | TTS Model Route |
|---|---|---|
| `ar-MSA` | Modern Standard Arabic | MSA voices (news, formal) |
| `ar-Gulf` | Saudi, UAE, Kuwait, Qatar, Bahrain, Oman | Gulf voice cluster |
| `ar-Egyptian` | Egypt, Sudan | Egyptian voice cluster |
| `ar-Levantine` | Lebanon, Syria, Jordan, Palestine | Levantine voice cluster |
| `ar-Maghrebi` | Morocco, Algeria, Tunisia, Libya | Maghrebi voice cluster (limited) |

### Detection Accuracy

Training corpus: MADAR + NADI shared task data + internal annotations

| Dialect | F1 Score |
|---|---|
| MSA | 0.94 |
| Egyptian | 0.91 |
| Gulf | 0.88 |
| Levantine | 0.86 |
| Maghrebi | 0.79 |

---

## 6. G2P (Grapheme-to-Phoneme)

### Arabic Phoneme Inventory

| Category | Phonemes |
|---|---|
| Vowels (short) | a, i, u |
| Vowels (long) | aː, iː, uː |
| Diphthongs | aw, aj |
| Stops | b, t, d, k, q, ʔ |
| Emphatic stops | tˤ, dˤ |
| Fricatives | f, θ, ð, s, z, ʃ, h, ħ, x, ɣ |
| Emphatic fricatives | sˤ, ðˤ |
| Nasals | m, n |
| Liquids | r, l |
| Glides | w, j |

### G2P Model

With full diacritization, Arabic G2P is nearly deterministic. The G2P system is a combination of:

1. **Rule-based layer**: Converts diacritics directly to phonemes (high accuracy for MSA)
2. **Neural G2P**: Handles foreign words, names, undiacritized residuals, dialect-specific allophony

```python
# Example rule-based core
DIACRITIC_MAP = {
    'َ': 'a', 'ُ': 'u', 'ِ': 'i',
    'ً': 'an', 'ٌ': 'un', 'ٍ': 'in',
    'ْ': '',   'ّ': 'GEMINATE',
}

def arabic_g2p(word_with_diacritics: str, dialect: str) -> list[str]:
    phonemes = []
    chars = list(word_with_diacritics)
    for i, ch in enumerate(chars):
        if ch in ARABIC_CONSONANTS:
            phoneme = CONSONANT_MAP[dialect].get(ch, CONSONANT_MAP['MSA'][ch])
            phonemes.append(phoneme)
        elif ch in DIACRITIC_MAP:
            phonemes.append(DIACRITIC_MAP[ch])
    return apply_phonological_rules(phonemes, dialect)
```

### Handling Foreign Words in Arabic Text

Foreign words in Arabic text fall into three categories:

| Category | Example | Handling |
|---|---|---|
| Transliterated loanword | "كومبيوتر" (computer) | Arabic G2P (already phonemicized) |
| Kept in Latin script | "iPhone" "API" | English G2P sub-pipeline |
| Proper noun (Arabic-script) | "مايكروسوفت" | Neural G2P + pronunciation dictionary |

---

## 7. Number and Date Verbalization

### Arabic Number Systems

Arabic has grammatical number (singular, dual, plural) which affects how numbers are spoken with nouns, and requires agreement for gender:

```
1  = واحد (masc.) / واحدة (fem.)
2  = اثنان (masc.) / اثنتان (fem.)
3-10 = reversed gender agreement with noun
11-99 = complex compound rules
```

### Number Verbalization Examples

```python
verbalize_number(3,   lang='ar-MSA', gender='fem')  → "ثلاثة"
verbalize_number(15,  lang='ar-MSA')                 → "خمسة عشر"
verbalize_number(2024,lang='ar-MSA')                 → "ألفان وأربعة وعشرون"
verbalize_number(1.5, lang='ar-Gulf')                → "واحد فاصل خمسة"
```

### Date Verbalization

```python
verbalize_date("2024-03-15", lang='ar-SA', calendar='gregorian')
→ "الخامس عشر من مارس ألفان وأربعة وعشرون"

verbalize_date("2024-03-15", lang='ar-SA', calendar='hijri')
→ "الخامس من رمضان ألف وأربعمائة وخمسة وأربعون"
```

### Currency Verbalization

```python
verbalize_currency(1250.50, currency='SAR', lang='ar-SA')
→ "ألف ومئتان وخمسون ريالاً وخمسون هللة"

verbalize_currency(1250.50, currency='AED', lang='ar-AE')
→ "ألف ومئتان وخمسون درهماً وخمسون فلساً"

verbalize_currency(1250.50, currency='EGP', lang='ar-EG')
→ "ألف ومئتان وخمسون جنيهاً وخمسون قرشاً"
```

---

## 8. Text Normalization

### Standard Arabic Text Cleaning

```python
import re, unicodedata

def normalize_arabic(text: str) -> str:
    # 1. NFKC Unicode normalization
    text = unicodedata.normalize('NFKC', text)

    # 2. Normalize Arabic letter variants
    text = text.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا')  # Alef normalization (for matching only — NOT for TTS input)
    text = text.replace('ة', 'ه')   # Ta marbuta → Ha (dialect normalization only)
    text = text.replace('ى', 'ي')   # Alef maqsura → Ya

    # 3. Remove tatweel (elongation character ـ) except in display contexts
    text = text.replace('\u0640', '')

    # 4. Strip non-Arabic non-Latin non-punctuation control chars
    text = re.sub(r'[\u200B-\u200F\u202A-\u202E\uFEFF]', '', text)

    return text.strip()
```

### Handling Special Tokens

| Input Type | Example | Normalization Action |
|---|---|---|
| URLs | `https://sawt.ai` | Replace with "رابط الموقع" or read aloud as letters (configurable) |
| Email addresses | `info@sawt.ai` | Read as "info at sawt dot ai" using language-appropriate connector |
| Hashtags | `#الذكاء_الاصطناعي` | Strip `#`, replace `_` with space |
| Emoji | `😊 🎉` | Replace with text description (ar: "وجه مبتسم") or remove (configurable) |
| Phone numbers | `+966 50 123 4567` | Verbalize digit by digit with locale-appropriate phrasing |
| Percent | `٪85` or `85%` | "خمسة وثمانون بالمئة" |
| Ordinal | `الـ1` | "الأول" |
| Time | `3:30 PM` | "الثالثة والنصف مساءً" |

### Whitespace and Punctuation

```python
def normalize_punctuation(text: str, dialect: str) -> str:
    # Arabic uses ، (U+060C) not , for commas — map if needed
    text = text.replace(',', '،')

    # Arabic question mark ؟ (U+061F) — normalize
    text = text.replace('?', '؟')

    # Collapse multiple spaces
    text = re.sub(r' +', ' ', text)

    # Sentence boundary detection for prosody breaks
    text = re.sub(r'([.!؟،])\s*', r'\1 ', text)

    return text.strip()
```

---

## 9. Pronunciation Dictionaries

### Format Specification

```yaml
# sawt-pronunciation-dict.yaml
# Format: surface form → phoneme string → dialect scope

entries:
  - word:     "سعودي أرامكو"
    phonemes: "saʕuːdiː ʔaˈraːmku"
    dialects: [MSA, Gulf]
    lang:     ar

  - word:     "شكراً"
    phonemes: "ʃukran"
    dialects: [MSA]
    phonemes_Gulf: "ɕukran"
    lang:     ar

  - word:     "واتساب"
    phonemes: "waːtsaːb"
    dialects: [all]
    lang:     ar
    source:   foreign-loanword

  - word:     "ChatGPT"
    phonemes: "tʃæt dʒiː piː tiː"
    lang:     en-in-ar
    note:     "English acronym commonly used in Arabic text"
```

### Dictionary Priority Stack

```
1. User custom dictionary (per-voice or per-project overrides)
2. Sawt AI curated Arabic dictionary (brand names, loanwords, abbreviations)
3. Dialect-specific pronunciation rules
4. Neural G2P model output
5. Rule-based G2P fallback
```

### Per-Dialect Overrides

Many words are pronounced differently across dialects:

| Word | MSA | Gulf | Egyptian |
|---|---|---|---|
| الآن | al-ʔaːna | al-ħiːn | dil-waʔti |
| ماذا | maːðaː | ʃuː | ʔeːh |
| كيف | kajfa | kɪːf | izzajjak |

The G2P router selects the appropriate dictionary layer based on the dialect label from Stage 5.

---

## 10. Pipeline Integration with TTS

### API Request Enrichment

```json
{
  "text": "حياك الله، كيف أقدر أساعدك اليوم؟",
  "voice_id": "rania-gulf",
  "model": "sawt-tts-v2",
  "_pipeline_meta": {
    "dialect_detected": "ar-Gulf",
    "dialect_confidence": 0.92,
    "diacritized_text": "حَيَّاكَ اللهُ، كَيْفَ أَقْدِرُ أُسَاعِدَكَ اليَوْمَ؟",
    "phoneme_sequence": "ħajjaːka-llaːh, kajfa ʔaqdiru ʔusaːʕidaka-ljawma",
    "normalization_applied": ["punctuation", "whitespace"],
    "arabizi_detected": false
  }
}
```

### Latency Budget

```
Input received          t=0ms
Unicode normalization   t=1ms
Arabizi detection       t=3ms
Dialect detection       t=33ms
Diacritization          t=113ms   ← bottleneck
Text normalization      t=118ms
G2P                     t=138ms
TTS model TTFB          t=338ms   (200ms model, streaming starts)
First audio chunk       t=438ms   (100ms buffering)

Total perceived TTFB:   ~440ms    ← target < 500ms for real-time agents
```

### Caching

- Diacritized forms cached by input hash (Redis, TTL 24h) — repeated phrases (greetings, menus) bypass diacritization latency
- G2P results cached per (word, dialect) tuple
- Dialect detection cached per session (dialect assumed stable within conversation)

---

*Last updated: 2026-03-12 | Sawt AI Platform Docs*
