---
sidebar_position: 3
title: "Speech-to-Text Service"
---

# STT Service Low-Level Design (LLD)

**Document ID:** LLD-STT-001  
**Version:** 1.0  
**Status:** Draft  
**Date:** 2026-03-11  
**Author:** Platform Architecture Team  

---

## 1. Document References

| Document | ID | Version | Description |
|----------|-----|---------|-------------|
| High-Level Design | HLD-SawtAI-001 | 1.2 | System-wide architecture |
| ADR-002 | ADR-002 | 1.0 | API Gateway (Kong) selection |
| ADR-003 | ADR-003 | 1.0 | Model Serving (Triton) selection |
| ADR-004 | ADR-004 | 1.0 | STT Model Selection |
| TTS Service LLD | LLD-TTS-001 | 1.0 | TTS service design |

---

## 2. Service Architecture

### 2.1 Component Diagram

```mermaid
graph TB
    subgraph "Client Layer"
        CLIENT[Client Applications]
        SDK[Mobile SDK]
        PHONE[Phone Bridge]
    end

    subgraph "Kong Gateway (ADR-002)"
        KONG[Kong API Gateway]
        RATE[Rate Limiter]
        AUTH[JWT Validation]
        SIZE[Size Limit: 100MB]
    end

    subgraph "STT Service (EKS)"
        subgraph "FastAPI Application"
            API[API Router]
            VAL[Input Validator]
            UPLOAD[Upload Handler]
            STREAM[Stream Handler]
            METRICS[Metrics Collector]
        end

        subgraph "Audio Processing"
            DECODER[Format Decoder]
            NORM[Audio Normalizer]
            VAD[VAD Processor]
            CHUNKER[Audio Chunker]
            RESAMPLER[Resampler]
        end

        subgraph "Inference Pipeline"
            TC[Triton Client]
            BATCH[Request Batcher]
            ALIGN[Force Aligner]
        end

        subgraph "Post-Processing"
            POST[Text Post-Processor]
            DIAR[Diarization Service]
            LANG[Language Detector]
            NER[Entity Formatter]
        end
    end

    subgraph "Triton Inference Server (ADR-003)"
        TRITON[Triton Server]
        STT[STT Model]
        VAD_MODEL[VAD Model]
        LANG_MODEL[LangID Model]
    end

    subgraph "External Services"
        S3[(S3 Storage)]
        REDIS[(Redis Cache)]
        KAFKA[Kafka Event Bus]
        SPEAKER[(Speaker DB)]
    end

    CLIENT -->|HTTP/REST| KONG
    SDK -->|WebSocket| KONG
    PHONE -->|gRPC| KONG
    
    KONG --> RATE --> AUTH --> SIZE --> API

    API --> VAL --> UPLOAD --> DECODER
    DECODER --> NORM --> RESAMPLER --> CHUNKER
    
    API --> STREAM --> VAD
    VAD -->|Voice detected| CHUNKER
    
    CHUNKER --> BATCH --> TC
    TC -->|gRPC| TRITON
    TRITON --> STT
    TRITON --> VAD_MODEL
    TRITON --> LANG_MODEL

    STT --> POST --> ALIGN
    POST --> LANG
    ALIGN --> DIAR
    
    DIAR -->|Speaker lookup| SPEAKER
    UPLOAD -->|Large files| S3
    API --> METRICS --> KAFKA
    
    VAL -->|Cache check| REDIS
```

### 2.2 Service Boundaries

| Component | Responsibility | Technology |
|-----------|---------------|------------|
| API Router | Route requests, content negotiation | FastAPI |
| Upload Handler | Handle multipart/form-data, S3 streaming | Python-multipart |
| Audio Decoder | Decode various audio formats | FFmpeg, pydub |
| Audio Normalizer | Sample rate, channel, volume normalization | librosa, FFmpeg |
| VAD Processor | Voice activity detection | Silero VAD / Triton |
| Audio Chunker | Segment long audio for processing | Custom logic |
| Triton Client | Model inference communication | Triton Python Client |
| Diarization Service | Speaker identification | PyAnnote / Triton |
| Force Aligner | Word-level timestamp alignment | Montreal Forced Aligner |
| Language Detector | Automatic language identification | FastText / Triton |

---

## 3. Endpoint Design

### 3.1 POST /v1/speech-to-text

Batch transcription endpoint for audio files.

**Request Schema:**
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "STTRequest",
  "type": "object",
  "properties": {
    "audio": {
      "type": "string",
      "format": "binary",
      "description": "Audio file content (multipart/form-data)"
    },
    "audio_url": {
      "type": "string",
      "format": "uri",
      "description": "URL to audio file (alternative to upload)"
    },
    "language": {
      "type": "string",
      "pattern": "^[a-z]{2}(-[A-Z]{2})?$",
      "description": "Language code (auto-detect if not provided)",
      "examples": ["ar", "ar-SA", "en"]
    },
    "model": {
      "type": "string",
      "enum": ["default", "whisper-large-v3", "whisper-medium", "nano"],
      "default": "default"
    },
    "prompt": {
      "type": "string",
      "maxLength": 244,
      "description": "Context/prompt to guide transcription"
    },
    "response_format": {
      "type": "string",
      "enum": ["json", "text", "srt", "verbose_json", "vtt"],
      "default": "json"
    },
    "timestamp_granularities": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": ["word", "segment"]
      },
      "default": ["segment"]
    },
    "diarization": {
      "type": "boolean",
      "default": false,
      "description": "Enable speaker diarization"
    },
    "num_speakers": {
      "type": "integer",
      "minimum": 1,
      "maximum": 20,
      "description": "Expected number of speakers (diarization hint)"
    },
    "speaker_names": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Known speaker names for identification"
    }
  }
}
```

**Response Schema (200 OK - verbose_json):**
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "STTResponse",
  "type": "object",
  "required": ["text", "duration_seconds", "audio_seconds_billed"],
  "properties": {
    "text": {
      "type": "string",
      "description": "Full transcribed text"
    },
    "language": {
      "type": "string",
      "description": "Detected/used language code"
    },
    "duration_seconds": {
      "type": "number",
      "description": "Audio duration in seconds"
    },
    "audio_seconds_billed": {
      "type": "number",
      "description": "Billable audio duration"
    },
    "request_id": {
      "type": "string",
      "format": "uuid"
    },
    "model": {
      "type": "string",
      "description": "Model used for transcription"
    },
    "segments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": { "type": "integer" },
          "seek": { "type": "integer" },
          "start": { "type": "number" },
          "end": { "type": "number" },
          "text": { "type": "string" },
          "tokens": {
            "type": "array",
            "items": { "type": "integer" }
          },
          "temperature": { "type": "number" },
          "avg_logprob": { "type": "number" },
          "compression_ratio": { "type": "number" },
          "no_speech_prob": { "type": "number" },
          "confidence": { "type": "number" },
          "speaker": {
            "type": "object",
            "properties": {
              "id": { "type": "string" },
              "label": { "type": "string" },
              "confidence": { "type": "number" }
            }
          }
        }
      }
    },
    "words": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "word": { "type": "string" },
          "start": { "type": "number" },
          "end": { "type": "number" },
          "confidence": { "type": "number" },
          "speaker_id": { "type": "string" }
        }
      }
    }
  }
}
```

**Error Responses:**
```json
{
  "400": {
    "code": "INVALID_AUDIO",
    "message": "Audio file is corrupt or unreadable"
  },
  "400": {
    "code": "UNSUPPORTED_FORMAT",
    "message": "Audio format 'aac' not supported",
    "supported_formats": ["wav", "mp3", "m4a", "webm", "ogg", "flac"]
  },
  "413": {
    "code": "FILE_TOO_LARGE",
    "message": "Audio file exceeds 100MB limit"
  },
  "429": {
    "code": "RATE_LIMITED",
    "message": "Rate limit exceeded"
  },
  "503": {
    "code": "MODEL_UNAVAILABLE",
    "message": "STT model temporarily unavailable"
  }
}
```

### 3.2 WS /v1/speech-to-text/stream

Real-time streaming transcription via WebSocket.

**Connection URL:**
```
wss://api.sawt.ai/v1/speech-to-text/stream?language=ar&diarization=true
```

**Client → Server Message Types:**

```json
// Initialize stream
{
  "type": "init",
  "request_id": "<uuid>",
  "config": {
    "language": "ar",
    "model": "nano",
    "diarization": false,
    "vad": true,
    "interim_results": true,
    "punctuation": true
  }
}

// Send audio chunk (binary frame, not JSON)
// Control message for audio metadata:
{
  "type": "audio_metadata",
  "format": "pcm_16000",
  "sample_rate": 16000,
  "channels": 1,
  "byte_length": 3200
}

// Signal end of audio
{
  "type": "finalize",
  "sequence_number": 42
}

// Ping keepalive
{
  "type": "ping",
  "timestamp": 1710153600
}
```

**Server → Client Message Types:**

```json
// Initialization acknowledgment
{
  "type": "init_ack",
  "request_id": "<uuid>",
  "session_id": "sess_abc123",
  "config": {
    "language": "ar",
    "sample_rate": 16000
  }
}

// Interim (partial) result
{
  "type": "result_interim",
  "sequence_number": 5,
  "is_final": false,
  "text": "  ",
  "confidence": 0.85,
  "audio_start": 0.0,
  "audio_end": 3.5
}

// Final result for utterance
{
  "type": "result_final",
  "sequence_number": 6,
  "is_final": true,
  "text": "  ",
  "confidence": 0.92,
  "audio_start": 0.0,
  "audio_end": 4.2,
  "words": [
    {
      "word": "",
      "start": 0.0,
      "end": 0.5,
      "confidence": 0.95
    }
  ]
}

// VAD event
{
  "type": "vad",
  "event": "speech_start",
  "timestamp": 5.2
}

// Error
{
  "type": "error",
  "code": "AUDIO_TOO_NOISY",
  "message": "Input audio signal too noisy for transcription"
}

// Complete
{
  "type": "complete",
  "total_duration_seconds": 45.5,
  "audio_seconds_billed": 42.0
}
```

---

## 4. Audio Input Handling

### 4.1 Supported Formats

| Format | Extension | MIME Type | Max Duration | Notes |
|--------|-----------|-----------|--------------|-------|
| WAV | .wav | audio/wav | 4 hours | Preferred format |
| MP3 | .mp3 | audio/mpeg | 4 hours | Most common |
| M4A | .m4a | audio/mp4 | 4 hours | iOS recordings |
| WebM | .webm | audio/webm | 4 hours | Web recordings |
| OGG | .ogg | audio/ogg | 4 hours | Open source |
| FLAC | .flac | audio/flac | 4 hours | Lossless |
| OPUS | .opus | audio/opus | 4 hours | Low latency |

### 4.2 Audio Normalization Pipeline

```mermaid
flowchart LR
    INPUT[Input Audio]
    DETECT[Format Detection]
    DECODE[FFmpeg Decode]
    RESAMPLE[Resample to 16kHz]
    MONO[Convert to Mono]
    NORM[Normalize Volume]
    VAD_TRIM[VAD Trim Silence]
    CHUNK[Chunk for Model]
    OUT[Processed Audio]
    
    INPUT --> DETECT --> DECODE --> RESAMPLE --> MONO --> NORM --> VAD_TRIM --> CHUNK --> OUT
```

### 4.3 Normalization Configuration

```python
class AudioNormalizer:
    """Normalize audio to model input requirements."""
    
    TARGET_SAMPLE_RATE = 16000
    TARGET_CHANNELS = 1
    TARGET_BIT_DEPTH = 16
    
    # Volume normalization
    TARGET_DBFS = -20.0  # Target loudness
    MAX_GAIN_DB = 30.0   # Prevent over-amplification
    
    async def normalize(
        self,
        audio_data: bytes,
        source_format: AudioFormat
    ) -> np.ndarray:
        """Normalize audio to standard format."""
        
        # Decode to PCM
        pcm_data = await self._decode(audio_data, source_format)
        
        # Resample if needed
        if source_format.sample_rate != self.TARGET_SAMPLE_RATE:
            pcm_data = librosa.resample(
                pcm_data,
                orig_sr=source_format.sample_rate,
                target_sr=self.TARGET_SAMPLE_RATE
            )
        
        # Convert to mono
        if source_format.channels > 1:
            pcm_data = librosa.to_mono(pcm_data)
        
        # Normalize volume
        pcm_data = self._normalize_volume(pcm_data)
        
        # Trim silence
        pcm_data = self._trim_silence(pcm_data)
        
        return pcm_data
    
    def _normalize_volume(self, audio: np.ndarray) -> np.ndarray:
        """Normalize to target dBFS."""
        current_db = 20 * np.log10(np.max(np.abs(audio)) + 1e-10)
        gain_needed = self.TARGET_DBFS - current_db
        
        # Limit gain to prevent noise amplification
        gain_needed = min(gain_needed, self.MAX_GAIN_DB)
        
        gain_linear = 10 ** (gain_needed / 20)
        return np.clip(audio * gain_linear, -1.0, 1.0)
```

### 4.4 Long Audio Chunking

```python
class AudioChunker:
    """Chunk long audio for processing."""
    
    # Chunk configuration
    CHUNK_DURATION_SECONDS = 30
    OVERLAP_SECONDS = 2
    MAX_CHUNK_DURATION = 60  # Maximum single chunk
    
    def chunk_audio(
        self,
        audio: np.ndarray,
        sample_rate: int
    ) -> List[AudioChunk]:
        """
        Split audio into overlapping chunks.
        
        Strategy:
        1. Target 30-second chunks with 2-second overlap
        2. Break at natural silence points when possible
        3. Ensure no chunk exceeds 60 seconds
        """
        chunk_samples = int(self.CHUNK_DURATION_SECONDS * sample_rate)
        overlap_samples = int(self.OVERLAP_SECONDS * sample_rate)
        
        chunks = []
        start = 0
        
        while start < len(audio):
            end = min(start + chunk_samples, len(audio))
            
            # Try to find silence near boundary for cleaner break
            if end < len(audio):
                silence_point = self._find_silence_near(
                    audio, end, sample_rate, window_ms=500
                )
                if silence_point:
                    end = silence_point
            
            chunk = AudioChunk(
                data=audio[start:end],
                start_time=start / sample_rate,
                end_time=end / sample_rate,
                is_overlap=start > 0,
                sequence=len(chunks)
            )
            chunks.append(chunk)
            
            # Move start with overlap
            start = end - overlap_samples
        
        return chunks
```

---

## 5. Streaming Transcription

### 5.1 Sequence Diagram

```mermaid
sequenceDiagram
    participant Client
    participant WS as WebSocket Handler
    participant VAD as VAD Processor
    participant BUF as Audio Buffer
    participant INF as Inference Engine
    participant TC as Triton Client
    participant POST as Post-Processor

    Client->>WS: Connect wss://.../stream
    WS-->>Client: init_ack

    loop Audio Streaming
        Client->>WS: Binary audio chunk
        WS->>VAD: Process chunk
        
        alt Speech Detected
            VAD-->>WS: speech_start event
            WS->>BUF: Accumulate audio
            
            BUF->>BUF: Buffer size >= 1s?
            alt Ready for inference
                BUF->>INF: Send buffer
                INF->>TC: Partial inference
                TC-->>INF: Partial tokens
                INF->>POST: Process partial
                POST-->>WS: Interim transcript
                WS-->>Client: result_interim
            end
            
        else Silence Detected
            VAD-->>WS: speech_end event
            WS->>BUF: Flush remaining
            BUF->>INF: Finalize utterance
            INF->>TC: Full inference
            TC-->>INF: Final tokens
            INF->>POST: Process final
            POST-->>WS: Final transcript
            WS-->>Client: result_final
            WS->>BUF: Clear buffer
        end
    end

    Client->>WS: finalize
    WS->>BUF: Flush all
    BUF->>INF: Process remaining
    INF-->>WS: Final results
    WS-->>Client: complete
    WS->>Client: Close connection
```

### 5.2 Streaming Configuration

```python
class StreamingConfig:
    """Configuration for real-time streaming."""
    
    # Audio buffering
    SAMPLE_RATE = 16000
    FRAME_DURATION_MS = 20  # 20ms frames
    FRAMES_PER_CHUNK = 50   # 1 second chunks
    
    # VAD configuration
    VAD_AGGRESSIVENESS = 2  # 0-3, higher = more aggressive
    VAD_FRAME_MS = 30
    SPEECH_PAD_MS = 300     # Pad speech segments
    
    # Inference triggering
    MIN_AUDIO_FOR_INFERENCE_MS = 500
    MAX_AUDIO_BEFORE_FORCE_MS = 5000
    INTERIM_RESULTS_INTERVAL_MS = 1000
    
    # Latency targets
    TARGET_E2E_LATENCY_MS = 300
    MAX_E2E_LATENCY_MS = 1000
```

### 5.3 VAD Integration

```python
class VADProcessor:
    """Voice Activity Detection for streaming."""
    
    def __init__(self, triton_client: TritonClient):
        self.triton = triton_client
        self.model_name = "silero_vad"
        
        self.speech_threshold = 0.5
        self.silence_threshold = 0.35
        self.min_speech_duration_ms = 250
        self.min_silence_duration_ms = 500
    
    async def process_chunk(
        self,
        audio_chunk: np.ndarray
    ) -> VADResult:
        """
        Process audio chunk and detect speech/silence.
        
        Returns:
            VADResult with speech probability and event type
        """
        # Run VAD model
        result = await self.triton.infer(
            model_name=self.model_name,
            inputs={"audio": audio_chunk}
        )
        
        speech_prob = result["speech_probability"]
        
        # State machine
        if speech_prob > self.speech_threshold:
            if self.state == VADState.SILENCE:
                self.state = VADState.SPEECH_START
                return VADResult(
                    probability=speech_prob,
                    event=VADEvent.SPEECH_START
                )
            self.state = VADState.SPEECH
            
        elif speech_prob < self.silence_threshold:
            if self.state == VADState.SPEECH:
                self.state = VADState.SPEECH_END
                return VADResult(
                    probability=speech_prob,
                    event=VADEvent.SPEECH_END
                )
            self.state = VADState.SILENCE
        
        return VADResult(
            probability=speech_prob,
            event=VADEvent.NONE
        )
```

---

## 6. Speaker Diarization Pipeline

### 6.1 Diarization Architecture

```mermaid
flowchart TB
    INPUT[Transcribed Audio]
    EMBED[Speaker Embedding<br/>Model]
    CLUSTER[Clustering<br/>Algorithm]
    LABEL[Speaker Labeling]
    IDENT[Speaker Identification]
    OUT[Diarized Transcript]
    
    subgraph "Embedding Extraction"
        SEG[Audio Segmentation]
        EMB
    end
    
    subgraph "Clustering"
        COS[Cosine Similarity]
        HC[Hierarchical Clustering]
    end
    
    INPUT --> SEG --> EMB --> COS --> HC --> LABEL
    LABEL --> IDENT
    IDENT -->|Known speakers| SPEAKER_DB[(Speaker DB)]
    LABEL --> OUT
```

### 6.2 Diarization Implementation

```python
class DiarizationService:
    """Speaker diarization for multi-speaker audio."""
    
    def __init__(self, triton_client: TritonClient):
        self.triton = triton_client
        self.embedding_model = "speaker_embedding"
        self.clustering = SpectralClustering()
    
    async def diarize(
        self,
        audio: np.ndarray,
        transcript_segments: List[Segment],
        num_speakers: Optional[int] = None
    ) -> List[DiarizedSegment]:
        """
        Perform speaker diarization.
        
        Args:
            audio: Normalized audio array
            transcript_segments: Transcribed text segments
            num_speakers: Expected speaker count (optional)
        
        Returns:
            Segments with speaker labels
        """
        # Extract speaker embeddings for each segment
        embeddings = []
        for segment in transcript_segments:
            segment_audio = self._extract_segment_audio(
                audio, segment.start, segment.end
            )
            embedding = await self._extract_embedding(segment_audio)
            embeddings.append(embedding)
        
        # Cluster embeddings
        if num_speakers:
            labels = self.clustering.fit_predict(
                embeddings, n_clusters=num_speakers
            )
        else:
            labels = self._estimate_and_cluster(embeddings)
        
        # Assign speaker labels
        diarized = []
        for segment, label in zip(transcript_segments, labels):
            diarized.append(DiarizedSegment(
                **segment.dict(),
                speaker_id=f"SPEAKER_{label:02d}",
                speaker_label=self._get_speaker_label(label)
            ))
        
        return diarized
    
    async def _extract_embedding(
        self,
        audio: np.ndarray
    ) -> np.ndarray:
        """Extract speaker embedding using Triton."""
        result = await self.triton.infer(
            model_name=self.embedding_model,
            inputs={"audio": audio}
        )
        return result["embedding"]
```

### 6.3 Speaker Identification

```python
class SpeakerIdentification:
    """Identify known speakers from embeddings."""
    
    def __init__(self, speaker_db: SpeakerDatabase):
        self.db = speaker_db
        self.similarity_threshold = 0.75
    
    async def identify_speaker(
        self,
        embedding: np.ndarray
    ) -> Optional[SpeakerIdentity]:
        """
        Identify speaker from known database.
        
        Returns:
            SpeakerIdentity if match found, None otherwise
        """
        # Search for similar embeddings
        candidates = await self.db.find_similar(
            embedding,
            threshold=self.similarity_threshold,
            limit=5
        )
        
        if not candidates:
            return None
        
        # Return best match
        best_match = max(candidates, key=lambda c: c.similarity)
        
        return SpeakerIdentity(
            id=best_match.id,
            name=best_match.name,
            confidence=best_match.similarity
        )
```

---

## 7. Timestamp Generation

### 7.1 Word-Level Timestamps

```python
class TimestampGenerator:
    """Generate accurate word-level timestamps."""
    
    def __init__(self, triton_client: TritonClient):
        self.triton = triton_client
        self.aligner_model = "forced_aligner"
    
    async def generate_word_timestamps(
        self,
        audio: np.ndarray,
        transcript: str,
        segment_start: float
    ) -> List[WordTimestamp]:
        """
        Generate word-level timestamps using forced alignment.
        
        Args:
            audio: Audio segment
            transcript: Transcribed text
            segment_start: Start time of segment in full audio
        
        Returns:
            List of words with start/end times
        """
        # Use Montreal Forced Aligner or similar
        result = await self.triton.infer(
            model_name=self.aligner_model,
            inputs={
                "audio": audio,
                "text": transcript
            }
        )
        
        words = []
        for word_data in result["word_alignments"]:
            words.append(WordTimestamp(
                word=word_data["word"],
                start=segment_start + word_data["start"],
                end=segment_start + word_data["end"],
                confidence=word_data.get("confidence", 1.0)
            ))
        
        return words
```

### 7.2 Timestamp Formats

| Granularity | Use Case | Accuracy |
|-------------|----------|----------|
| Segment | Long-form transcription | ±0.5s |
| Word | Subtitle generation | ±0.1s |
| Phoneme | Pronunciation analysis | ±0.05s |

---

## 8. Language Detection

### 8.1 Automatic Language Detection

```python
class LanguageDetector:
    """Automatic language identification for audio."""
    
    SUPPORTED_LANGUAGES = [
        "ar",      # Arabic (general)
        "ar-SA",   # Saudi Arabic
        "ar-AE",   # Emirati Arabic
        "ar-EG",   # Egyptian Arabic
        "ar-MA",   # Moroccan Arabic
        "ar-IQ",   # Iraqi Arabic
        "en",      # English
        "fr",      # French
    ]
    
    def __init__(self, triton_client: TritonClient):
        self.triton = triton_client
        self.model_name = "langid_voxlingua"
    
    async def detect_language(
        self,
        audio: np.ndarray,
        hint_language: Optional[str] = None
    ) -> LanguageDetectionResult:
        """
        Detect spoken language in audio.
        
        Args:
            audio: Audio sample (preferably 5-10 seconds)
            hint_language: Optional hint for ambiguous cases
        
        Returns:
            Detected language with confidence
        """
        result = await self.triton.infer(
            model_name=self.model_name,
            inputs={"audio": audio}
        )
        
        # Get top predictions
        predictions = result["language_probs"]
        top_lang = max(predictions, key=predictions.get)
        confidence = predictions[top_lang]
        
        # Apply hint if confidence is low
        if confidence < 0.7 and hint_language:
            if hint_language in predictions:
                if predictions[hint_language] > 0.3:
                    top_lang = hint_language
                    confidence = predictions[hint_language]
        
        return LanguageDetectionResult(
            language=top_lang,
            confidence=confidence,
            alternatives=predictions
        )
    
    def map_to_model_language(
        self,
        detected_lang: str
    ) -> str:
        """Map detected language to available STT model."""
        # Map dialects to model capabilities
        dialect_mapping = {
            "ar-SA": "ar",
            "ar-AE": "ar",
            "ar-EG": "ar",
            "ar-MA": "ar",
            "ar-IQ": "ar",
        }
        
        return dialect_mapping.get(detected_lang, detected_lang)
```

### 8.2 Language Fallback Behavior

| Scenario | Behavior |
|----------|----------|
| High confidence (>0.9) | Use detected language |
| Medium confidence (0.7-0.9) | Use detected + hint if provided |
| Low confidence (<0.7) | Use hint or default to Arabic |
| Code-switching detected | Use multilingual model |

---

## 9. Response Schema Details

### 9.1 Complete Response Example

```json
{
  "text": "   .",
  "language": "ar",
  "duration_seconds": 45.5,
  "audio_seconds_billed": 42.0,
  "request_id": "550e8400-e29b-41d4-a716-446655440000",
  "model": "whisper-large-v3",
  "confidence": 0.89,
  "segments": [
    {
      "id": 0,
      "seek": 0,
      "start": 0.0,
      "end": 8.5,
      "text": "  ",
      "tokens": [50364, 7730, 358, 1234, 50257],
      "temperature": 0.0,
      "avg_logprob": -0.234,
      "compression_ratio": 1.5,
      "no_speech_prob": 0.02,
      "confidence": 0.92,
      "speaker": {
        "id": "SPEAKER_00",
        "label": "",
        "confidence": 0.88
      }
    },
    {
      "id": 1,
      "seek": 850,
      "start": 8.5,
      "end": 18.2,
      "text": "  .",
      "confidence": 0.87,
      "speaker": {
        "id": "SPEAKER_01",
        "label": "",
        "confidence": 0.82
      }
    }
  ],
  "words": [
    {
      "word": "",
      "start": 0.2,
      "end": 0.8,
      "confidence": 0.95,
      "speaker_id": "SPEAKER_00"
    },
    {
      "word": "",
      "start": 0.9,
      "end": 1.5,
      "confidence": 0.93,
      "speaker_id": "SPEAKER_00"
    }
  ],
  "metadata": {
    "processing_time_ms": 2340,
    "model_inference_time_ms": 1850,
    "audio_normalization_applied": true,
    "vad_trimmed_seconds": 3.5
  }
}
```

---

## 10. Metering

### 10.1 Billing Model

STT billing is based on **audio seconds processed**:

| Model Tier | Rate (per audio minute) | Notes |
|------------|------------------------|-------|
| nano | $0.005 | Real-time, lower accuracy |
| default | $0.01 | Balanced accuracy/speed |
| whisper-medium | $0.02 | High accuracy |
| whisper-large-v3 | $0.04 | Best accuracy |

### 10.2 Metering Event Schema

```json
{
  "event_type": "stt.request.completed",
  "timestamp": "2026-03-11T10:30:00Z",
  "request_id": "550e8400-e29b-41d4-a716-446655440000",
  "organization_id": "org_12345",
  "user_id": "user_67890",
  "session_id": "sess_abc123",
  "metrics": {
    "audio_duration_seconds": 45.5,
    "audio_seconds_billed": 42.0,
    "vad_trimmed_seconds": 3.5,
    "model": "whisper-large-v3",
    "language": "ar",
    "diarization_enabled": true,
    "num_speakers_detected": 2,
    "latency_ms": {
      "total": 2340,
      "download": 120,
      "normalization": 150,
      "inference": 1850,
      "post_processing": 220
    }
  },
  "cache_hit": false,
  "streaming": false
}
```

### 10.3 Billing Calculation

```python
class STTMeteringService:
    """Calculate and emit STT billing events."""
    
    BILLING_RATES = {
        "nano": 0.005 / 60,        # per second
        "default": 0.01 / 60,
        "whisper-medium": 0.02 / 60,
        "whisper-large-v3": 0.04 / 60,
    }
    
    DIARIZATION_MULTIPLIER = 1.5
    
    def calculate_billable_seconds(
        self,
        audio_duration_seconds: float,
        vad_trimmed_seconds: float
    ) -> float:
        """
        Calculate billable audio seconds.
        
        Billable = Duration - VAD trimmed (silence removed)
        Minimum charge: 1 second
        """
        billable = audio_duration_seconds - vad_trimmed_seconds
        return max(billable, 1.0)
    
    def calculate_cost(
        self,
        billable_seconds: float,
        model_tier: str,
        diarization_enabled: bool
    ) -> Decimal:
        """Calculate request cost."""
        base_rate = self.BILLING_RATES[model_tier]
        
        if diarization_enabled:
            base_rate *= self.DIARIZATION_MULTIPLIER
        
        return Decimal(str(billable_seconds * base_rate))
```

---

## 11. Error Handling

### 11.1 Error Categories

```python
class STTError(Exception):
    """Base STT error."""
    def __init__(
        self,
        code: str,
        message: str,
        status_code: int,
        retryable: bool = False,
        details: Optional[Dict] = None
    ):
        self.code = code
        self.message = message
        self.status_code = status_code
        self.retryable = retryable
        self.details = details or {}

class InvalidAudioError(STTError):
    def __init__(self, reason: str):
        super().__init__(
            code="INVALID_AUDIO",
            message=f"Audio file is invalid: {reason}",
            status_code=400,
            retryable=False
        )

class UnsupportedFormatError(STTError):
    def __init__(self, format: str):
        super().__init__(
            code="UNSUPPORTED_FORMAT",
            message=f"Audio format '{format}' is not supported",
            status_code=400,
            retryable=False,
            details={
                "supported_formats": ["wav", "mp3", "m4a", "webm", "ogg", "flac"]
            }
        )

class AudioTooNoisyError(STTError):
    def __init__(self, snr_db: float):
        super().__init__(
            code="AUDIO_TOO_NOISY",
            message=f"Audio signal-to-noise ratio too low ({snr_db:.1f} dB)",
            status_code=400,
            retryable=False,
            details={"min_snr_required_db": 10}
        )
```

### 11.2 Error Recovery Strategies

| Error Type | Recovery Action | Client Guidance |
|------------|-----------------|-----------------|
| Invalid audio | Reject with details | Re-encode audio |
| Unsupported format | Suggest conversion | Use supported format |
| Audio too noisy | Reject with SNR info | Use better microphone |
| Model timeout | Retry with backoff | Retry request |
| Model unavailable | Queue or fallback | Retry later |
| Partial failure | Return partial results | Handle gracefully |

---

## 12. Performance Optimization

### 12.1 Request Batching

```python
class STTRequestBatcher:
    """Batch STT requests for efficient GPU utilization."""
    
    def __init__(
        self,
        max_batch_size: int = 8,
        max_wait_ms: int = 100
    ):
        self.max_batch_size = max_batch_size
        self.max_wait_ms = max_wait_ms
        self._queue: asyncio.Queue = asyncio.Queue()
    
    async def submit(
        self,
        audio: np.ndarray,
        config: TranscriptionConfig
    ) -> asyncio.Future:
        """Submit request to batch queue."""
        future = asyncio.Future()
        await self._queue.put(BatchItem(
            audio=audio,
            config=config,
            future=future
        ))
        return future
    
    async def batch_loop(self):
        """Process batches continuously."""
        while True:
            batch = []
            deadline = time.time() + (self.max_wait_ms / 1000)
            
            # Collect batch
            while len(batch) < self.max_batch_size:
                timeout = deadline - time.time()
                if timeout <= 0:
                    break
                
                try:
                    item = await asyncio.wait_for(
                        self._queue.get(),
                        timeout=max(timeout, 0.001)
                    )
                    batch.append(item)
                except asyncio.TimeoutError:
                    break
            
            if batch:
                await self._process_batch(batch)
```

### 12.2 Caching Strategy

```python
class STTCache:
    """Cache transcription results for repeated content."""
    
    def generate_cache_key(
        self,
        audio: np.ndarray,
        language: str,
        model: str
    ) -> str:
        """Generate cache key from audio fingerprint."""
        # Compute perceptual hash of audio
        fingerprint = self._audio_fingerprint(audio)
        
        # Hash with parameters
        key_data = f"{fingerprint}:{language}:{model}"
        return hashlib.sha256(key_data.encode()).hexdigest()
    
    def _audio_fingerprint(
        self,
        audio: np.ndarray,
        sample_rate: int = 16000
    ) -> str:
        """Generate perceptual audio fingerprint."""
        # Downsample for fingerprinting
        target_sr = 8000
        if sample_rate != target_sr:
            audio = librosa.resample(
                audio,
                orig_sr=sample_rate,
                target_sr=target_sr
            )
        
        # Compute spectrogram features
        spec = np.abs(librosa.stft(audio, n_fft=512))
        
        # Create compact hash
        # Use top frequencies per time window
        peaks = np.argmax(spec, axis=0)
        fingerprint = hashlib.sha256(peaks.tobytes()).hexdigest()[:16]
        
        return fingerprint
```

---

## 13. Deployment Configuration

### 13.1 Kubernetes Resources

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: stt-service
  namespace: sawt-ai
spec:
  replicas: 3
  selector:
    matchLabels:
      app: stt-service
  template:
    metadata:
      labels:
        app: stt-service
    spec:
      containers:
      - name: stt-api
        image: sawt-ai/stt-service:v1.0.0
        ports:
        - containerPort: 8000
        env:
        - name: TRITON_SERVER_URL
          value: "triton-inference.sawt-ai.svc.cluster.local:8001"
        - name: REDIS_URL
          value: "redis-cluster.sawt-ai.svc.cluster.local:6379"
        - name: S3_BUCKET
          value: "sawt-ai-audio-uploads"
        - name: MAX_AUDIO_SIZE_MB
          value: "100"
        - name: MAX_CONCURRENT_STREAMS
          value: "200"
        resources:
          requests:
            memory: "1Gi"
            cpu: "1000m"
          limits:
            memory: "4Gi"
            cpu: "4000m"
        livenessProbe:
          httpGet:
            path: /health/live
            port: 8000
          initialDelaySeconds: 10
          periodSeconds: 10
        readinessProbe:
          httpGet:
            path: /health/ready
            port: 8000
          initialDelaySeconds: 5
          periodSeconds: 5
```

### 13.2 Autoscaling

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: stt-service-hpa
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: stt-service
  minReplicas: 3
  maxReplicas: 30
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 70
  - type: Resource
    resource:
      name: memory
      target:
        type: Utilization
        averageUtilization: 80
  - type: Pods
    pods:
      metric:
        name: active_streaming_connections
      target:
        type: AverageValue
        averageValue: "30"
  behavior:
    scaleUp:
      stabilizationWindowSeconds: 30
      policies:
      - type: Percent
        value: 100
        periodSeconds: 30
    scaleDown:
      stabilizationWindowSeconds: 300
      policies:
      - type: Percent
        value: 10
        periodSeconds: 60
```

---

## 14. Monitoring & Observability

### 14.1 Key Metrics

| Metric | Type | Description | Alert Threshold |
|--------|------|-------------|-----------------|
| stt_request_duration | Histogram | End-to-end request latency | p99 > 5s |
| stt_inference_duration | Histogram | Model inference time | p99 > 3s |
| stt_audio_seconds_processed | Counter | Total audio processed | - |
| stt_active_streams | Gauge | Current streaming connections | > 500 |
| stt_word_error_rate | Gauge | WER on validation set | > 0.15 |
| stt_cache_hit_ratio | Gauge | Cache hit percentage | < 0.2 |
| stt_errors_total | Counter | Error count by type | rate > 0.01 |
| stt_vad_speech_ratio | Gauge | Speech vs silence ratio | < 0.1 |

### 14.2 Tracing

```python
from opentelemetry import trace

tracer = trace.get_tracer("stt-service")

async def transcribe(request: STTRequest):
    with tracer.start_as_current_span("stt.transcribe") as span:
        span.set_attribute("audio.duration_seconds", request.duration)
        span.set_attribute("audio.format", request.format)
        span.set_attribute("model", request.model)
        
        with tracer.start_span("audio_normalization"):
            normalized = await normalize_audio(request.audio)
        
        with tracer.start_span("model_inference"):
            result = await run_inference(normalized)
        
        with tracer.start_span("post_processing"):
            if request.diarization:
                result = await add_diarization(result)
            if request.word_timestamps:
                result = await add_word_timestamps(result)
        
        span.set_attribute("transcript.length", len(result.text))
```

---

## 15. Appendix

### 15.1 Glossary

| Term | Definition |
|------|------------|
| VAD | Voice Activity Detection - identifies speech vs silence |
| Diarization | Speaker segmentation and identification |
| WER | Word Error Rate - transcription accuracy metric |
| Forced Alignment | Matching transcript words to audio timestamps |
| Triton | NVIDIA Triton Inference Server |
| SNR | Signal-to-Noise Ratio - audio quality measure |

### 15.2 Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-03-11 | Platform Team | Initial LLD |

---

**END OF DOCUMENT**
