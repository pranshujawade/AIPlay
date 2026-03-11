---
sidebar_position: 8
title: "ADR-008: Agent Runtime Technology"
---

# ADR-008: Agent Runtime & Real-Time Media Technology

## Status

**Accepted** | Proposed: 2024-02-10 | Accepted: 2024-02-17

## Context

Sawt AI is building conversational AI agents and multi-agent meeting capabilities that require real-time bidirectional audio communication. This is a core differentiator for our platform and requires careful technology selection.

### Use Cases

| Use Case | Description | Participants | Latency Requirement |
|----------|-------------|--------------|---------------------|
| Single-Agent Conversations | User talks with one AI agent | 1 Human + 1 AI | < 500ms turn-around |
| Multi-Agent Meetings | Multiple AI agents discuss with user | 1 Human + N AI | < 300ms audio latency |
| Phone Integration | PSTN/SIP calls with AI agents | 1 Human + 1 AI | < 500ms turn-around |
| Web Widget | Embedded voice chat on websites | 1 Human + 1 AI | < 500ms turn-around |

### Technical Requirements

| Requirement | Priority | Description |
|-------------|----------|-------------|
| Low Latency Audio | Must Have | < 300ms end-to-end audio latency |
| Echo Cancellation | Must Have | AEC for speaker/microphone scenarios |
| Noise Suppression | Must Have | NS for clear audio in noisy environments |
| Phone Integration | Must Have | SIP/PSTN support for phone calls |
| Recording | Must Have | Call/meeting recording for compliance |
| WebRTC Support | Must Have | Browser-based real-time communication |
| Mobile SDKs | Must Have | Native iOS, Android, Flutter support |
| Multi-Party Audio | Must Have | Support N participants in single room |
| Server-Side Agents | Must Have | AI agents as room participants |
| Scalability | Must Have | 1000+ concurrent rooms |
| Open Source | Should Have | Avoid vendor lock-in, community support |

## Decision

We will use **LiveKit** as the real-time media transport layer for conversational agents and multi-agent meeting rooms.

### LiveKit Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Layer"]
        WEB[Web Browser<br/>LiveKit JS SDK]
        IOS[iOS App<br/>LiveKit Swift SDK]
        ANDROID[Android App<br/>LiveKit Kotlin SDK]
        FLUTTER[Flutter App<br/>LiveKit Flutter SDK]
        PHONE[Phone<br/>SIP/PSTN via Twilio]
    end

    subgraph LiveKitInfra["LiveKit Infrastructure"]
        SIGNAL[Signaling Server<br/>WebSocket]
        SFU[SFU Server<br/>Selective Forwarding Unit]
        TURN[TURN Server<br/>NAT Traversal]
        LIVEKIT[LiveKit Server<br/>Go-based]
    end

    subgraph Agents["AI Agent Layer"]
        AGENT1[STT Agent<br/>Speech-to-Text]
        AGENT2[LLM Agent<br/>Language Model]
        AGENT3[TTS Agent<br/>Text-to-Speech]
        ORCH[Agent Orchestrator<br/>Turn-taking Logic]
    end

    subgraph Storage["Storage"]
        S3[(S3<br/>Recordings)]
        REDIS[(Redis<br/>Room State)]
    end

    WEB -->|WebRTC| SFU
    IOS -->|WebRTC| SFU
    ANDROID -->|WebRTC| SFU
    FLUTTER -->|WebRTC| SFU
    PHONE -->|SIP| SFU

    SFU <-->|Media Tracks| AGENT1
    SFU <-->|Media Tracks| AGENT2
    SFU <-->|Media Tracks| AGENT3

    AGENT1 -->|Text| ORCH
    ORCH -->|Response| AGENT2
    AGENT2 -->|Text| AGENT3
    AGENT3 -->|Audio| SFU

    SFU -->|Record| S3
    LIVEKIT -->|State| REDIS
```

### Why LiveKit

#### Comparison with Alternatives

| Criteria | LiveKit | Twilio Voice | Custom WebRTC | Vonage | Daily.co |
|----------|---------|--------------|---------------|--------|----------|
| **Open Source** | Yes (Apache 2.0) | No | Yes | No | No |
| **AI Agent Framework** | Native | Limited | Build from scratch | Limited | Limited |
| **Multi-Party Support** | Excellent | Limited | Complex | Good | Good |
| **SIP/PSTN** | Via Twilio | Native | Complex | Native | Limited |
| **Mobile SDKs** | All platforms | All platforms | Build all | All platforms | All platforms |
| **Server-Side Agents** | Native | Limited | Complex | Limited | Limited |
| **Cost at Scale** | Low | High | Medium | Medium | Medium |
| **Self-Hostable** | Yes | No | Yes | No | No |
| **Recording** | Built-in | Built-in | Build | Built-in | Built-in |
| **Community** | Active | Large | Fragmented | Medium | Small |

#### Detailed Rationale

**1. Open Source (Apache 2.0)**
- Full source code access for debugging and customization
- No vendor lock-in; can self-host or use LiveKit Cloud
- Active community contributions and rapid feature development
- Can fork and modify for specific Arabic audio requirements

**2. Purpose-Built AI Agent Framework**

LiveKit's "Agents" framework is specifically designed for AI voice agents:

```python
# Example LiveKit Agent (Python)
from livekit.agents import Agent, JobContext, WorkerOptions, cli

class SawtAgent(Agent):
    def __init__(self):
        super().__init__()
        self.stt = WhisperSTT()
        self.llm = ArabicLLM()
        self.tts = SawtTTS()

    async def on_speech(self, audio_frame):
        # Transcribe user speech
        text = await self.stt.transcribe(audio_frame)

        # Generate response
        response = await self.llm.generate(text)

        # Synthesize audio
        audio = await self.tts.synthesize(response)

        # Send back to room
        await self.publish_audio(audio)

if __name__ == "__main__":
    cli.run_app(WorkerOptions(entrypoint_fnc=SawtAgent))
```

**3. Multi-Party Room Support**

Critical for multi-agent meetings:

```mermaid
flowchart TB
    subgraph MeetingRoom["LiveKit Room: 'strategy-meeting-123'"]
        USER[User Participant<br/>Microphone + Speaker]
        AGENT_A[Agent A<br/>Strategy Expert]
        AGENT_B[Agent B<br/>Market Analyst]
        AGENT_C[Agent C<br/>Financial Advisor]
    end

    subgraph Orchestration["Turn-Taking Orchestration"]
        ORCH[Agent Orchestrator]
    end

    USER <-->|Audio| AGENT_A
    USER <-->|Audio| AGENT_B
    USER <-->|Audio| AGENT_C

    AGENT_A <-->|Audio| AGENT_B
    AGENT_A <-->|Audio| AGENT_C
    AGENT_B <-->|Audio| AGENT_C

    ORCH -->|Control| AGENT_A
    ORCH -->|Control| AGENT_B
    ORCH -->|Control| AGENT_C
```

**4. SIP/PSTN Integration**

LiveKit integrates with Twilio for phone connectivity:

```mermaid
flowchart LR
    PHONE[PSTN Phone] -->|SIP| TWILIO[Twilio SIP]
    TWILIO -->|WebRTC| LIVEKIT[LiveKit SFU]
    LIVEKIT <-->|Media| AGENT[AI Agent]
```

**5. Server-Side Agent Participants**

Our STT+LLM+TTS pipeline runs as a LiveKit agent:

```mermaid
sequenceDiagram
    participant User as User Client
    participant SFU as LiveKit SFU
    participant STT as STT Agent
    participant LLM as LLM Agent
    participant TTS as TTS Agent

    User->>SFU: Join Room
    STT->>SFU: Join as Agent
    LLM->>SFU: Join as Agent
    TTS->>SFU: Join as Agent

    User->>SFU: Speak (Audio Track)
    SFU->>STT: Forward Audio
    STT->>STT: Transcribe
    STT->>LLM: Send Transcript
    LLM->>LLM: Generate Response
    LLM->>TTS: Send Response Text
    TTS->>TTS: Synthesize Audio
    TTS->>SFU: Publish Audio Track
    SFU->>User: Play Audio Response
```

**6. Scalability**

LiveKit SFU scales horizontally:

| Metric | Capacity | Notes |
|--------|----------|-------|
| Rooms per Node | 500-1000 | Depends on participant count |
| Participants per Room | 100+ | For meetings; agents typically < 10 |
| Audio Tracks per Room | 200+ | SFU selectively forwards |
| Concurrent Connections | 10,000+ | With proper load balancing |

### Multi-Agent Meeting Architecture

```mermaid
flowchart TB
    subgraph Meeting["Multi-Agent Meeting"]
        ROOM[LiveKit Room]

        subgraph Participants["Participants"]
            USER[User<br/>Human Participant]
            AGENT1[Agent 1<br/>Domain Expert A]
            AGENT2[Agent 2<br/>Domain Expert B]
            AGENT3[Agent 3<br/>Domain Expert C]
        end

        subgraph Orchestrator["Meeting Orchestrator"]
            ORCH[Turn-Taking Logic]
            QUEUE[Response Queue]
            MIX[Audio Mixer Control]
        end
    end

    subgraph Pipeline["Agent Pipeline per Agent"]
        STT[STT Service]
        LLM[LLM Service]
        TTS[TTS Service]
    end

    USER <-->|Audio| ROOM
    AGENT1 <-->|Audio| ROOM
    AGENT2 <-->|Audio| ROOM
    AGENT3 <-->|Audio| ROOM

    ROOM -->|Audio| STT
    STT -->|Text| LLM
    LLM -->|Response| ORCH
    ORCH -->|Approved| QUEUE
    QUEUE -->|Next| TTS
    TTS -->|Audio| ROOM

    ORCH -->|Mute/Unmute| MIX
    MIX -->|Control| AGENT1
    MIX -->|Control| AGENT2
    MIX -->|Control| AGENT3
```

**Turn-Taking Logic:**

```python
class MeetingOrchestrator:
    def __init__(self):
        self.agents = {}
        self.speaking_queue = asyncio.Queue()
        self.current_speaker = None

    async def on_agent_response(self, agent_id: str, response: str):
        """Queue agent response for turn-taking"""
        await self.speaking_queue.put({
            'agent_id': agent_id,
            'response': response,
            'priority': self.calculate_priority(agent_id, response),
            'timestamp': time.time()
        })

    async def turn_taking_loop(self):
        """Main loop managing who speaks when"""
        while True:
            # Wait for next response
            next_speaker = await self.speaking_queue.get()

            # Mute current speaker if any
            if self.current_speaker:
                await self.mute_agent(self.current_speaker)

            # Unmute next speaker
            await self.unmute_agent(next_speaker['agent_id'])
            self.current_speaker = next_speaker['agent_id']

            # Wait for speech to complete (detected by VAD)
            await self.wait_for_silence(next_speaker['agent_id'])
```

## Consequences

### Positive Consequences

1. **Battle-Tested WebRTC Infrastructure**
   - Production-proven by OpenAI, Character.AI, and others
   - Handles edge cases (NAT traversal, network changes, packet loss)
   - Built-in congestion control and adaptive bitrate

2. **Multi-Party Audio Support**
   - SFU architecture scales to many participants
   - Selective forwarding reduces bandwidth
   - Essential for multi-agent meeting use case

3. **Open Source Benefits**
   - No vendor lock-in
   - Can customize for Arabic audio requirements
   - Community contributions and rapid development
   - Can self-host for data sovereignty

4. **AI Agent Framework**
   - Purpose-built for conversational AI
   - Server-side agent SDKs (Python, Go)
   - Built-in audio processing pipeline hooks

5. **Comprehensive SDK Support**
   - JavaScript/TypeScript for web
   - Swift for iOS
   - Kotlin for Android
   - Flutter for cross-platform
   - React Native for mobile

6. **Phone Integration**
   - SIP trunking via Twilio
   - PSTN connectivity
   - Same agent code for web and phone

7. **Recording and Compliance**
   - Built-in egress for recording
   - S3 integration for storage
   - Compliance with recording regulations

### Negative Consequences

1. **Infrastructure Management (Self-Hosted)**
   - Must operate SFU, TURN, and signaling servers
   - Requires Kubernetes expertise
   - Monitoring and alerting for media servers

2. **LiveKit Project Health Dependency**
   - Success tied to LiveKit's continued development
   - If project stagnates, may need migration
   - Community size smaller than Twilio

3. **Learning Curve**
   - Team must learn LiveKit concepts (rooms, tracks, participants)
   - WebRTC debugging is complex
   - Requires understanding of media pipelines

4. **Integration Complexity**
   - Must integrate with existing STT/LLM/TTS services
   - Custom agent orchestration logic required
   - Multi-agent turn-taking is non-trivial

5. **Operational Complexity**
   - Media servers are stateful
   - Geographic distribution for low latency
   - Capacity planning for concurrent rooms

### Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| LiveKit project abandonment | Low | High | Open source (Apache 2.0); can fork and maintain; large commercial users ensure continuity |
| Self-hosting operational burden | Medium | Medium | Start with LiveKit Cloud; migrate to self-hosted when scale justifies; invest in automation |
| WebRTC compatibility issues | Medium | Medium | Comprehensive device testing; fallback to PSTN for problematic clients; monitoring |
| Scaling bottlenecks | Medium | High | Horizontal scaling with load balancer; geographic distribution; capacity planning |
| Audio quality issues | Medium | High | Extensive testing with Arabic audio; custom AEC/NS tuning; quality monitoring |
| Integration complexity | High | Medium | Phased rollout; extensive testing; dedicated agent infrastructure team |

### Cost Analysis

| Deployment Model | Monthly Cost (1000 concurrent) | Pros | Cons |
|-----------------|-------------------------------|------|------|
| LiveKit Cloud | ~$3,000-5,000 | Managed, zero ops | Higher cost, less control |
| Self-Hosted (AWS) | ~$1,500-2,500 | Full control, lower cost | Operational overhead |
| Hybrid | ~$2,000-3,500 | Flexibility | Complexity |

**Recommendation**: Start with LiveKit Cloud for rapid development, migrate to self-hosted at scale.

## Alternatives Considered

### Alternative 1: Twilio Voice SDK

**Rejected:**
- Proprietary and expensive at scale
- Not designed for multi-party AI-to-AI audio
- Limited server-side agent capabilities
- Vendor lock-in concerns

### Alternative 2: Custom WebRTC (Janus/Mediasoup)

**Rejected:**
- Massive engineering effort (6+ months)
- Not core competency for Sawt AI
- Maintenance burden
- Would delay time-to-market

### Alternative 3: Vonage

**Rejected:**
- Similar to Twilio (proprietary, expensive)
- Less mature AI agent support
- Smaller community

### Alternative 4: Daily.co

**Rejected:**
- Smaller company, less mature
- Limited AI-specific features
- Uncertain long-term viability

### Alternative 5: PeerJS

**Rejected:**
- Mesh architecture doesn't scale
- No server-side component
- Not suitable for production

## Implementation Roadmap

### Phase 1: Foundation (Weeks 1-3)
- [ ] Set up LiveKit Cloud for development
- [ ] Deploy LiveKit server on EKS (staging)
- [ ] Configure TURN servers for NAT traversal
- [ ] Set up monitoring (Prometheus/Grafana)

### Phase 2: Single Agent (Weeks 4-6)
- [ ] Implement basic STT+LLM+TTS agent
- [ ] Web client integration
- [ ] Phone integration via Twilio SIP
- [ ] Recording and storage

### Phase 3: Multi-Agent (Weeks 7-10)
- [ ] Design agent orchestration protocol
- [ ] Implement turn-taking logic
- [ ] Multi-agent meeting rooms
- [ ] Agent specialization (different voices/personalities)

### Phase 4: Scale & Optimize (Weeks 11-12)
- [ ] Migrate to self-hosted LiveKit
- [ ] Geographic distribution
- [ ] Performance optimization
- [ ] Load testing at 1000+ concurrent

## Monitoring Strategy

```mermaid
flowchart TB
    subgraph Metrics["Key Metrics"]
        LATENCY[Audio Latency]
        QUALITY[Audio Quality<br/>MOS Score]
        ROOMS[Active Rooms]
        PARTICIPANTS[Participants per Room]
        TRACKS[Published Tracks]
        BANDWIDTH[Bandwidth Usage]
    end

    subgraph Alerts["Alerting"]
        HIGH_LATENCY[Latency > 300ms]
        LOW_QUALITY[MOS < 3.5]
        HIGH_PACKET_LOSS[Loss > 1%]
        CAPACITY[Room Limit Approaching]
    end

    LATENCY --> HIGH_LATENCY
    QUALITY --> LOW_QUALITY
    TRACKS --> HIGH_PACKET_LOSS
    ROOMS --> CAPACITY
```

**Critical Metrics:**

| Metric | Warning | Critical | Action |
|--------|---------|----------|--------|
| End-to-end latency | > 200ms | > 300ms | Scale SFU; check network |
| Audio MOS score | < 4.0 | < 3.5 | Check AEC/NS; investigate codec |
| Packet loss | > 0.5% | > 1% | Check network; adjust bitrate |
| Jitter | > 30ms | > 50ms | Check network path |
| Active rooms | > 80% capacity | > 95% capacity | Scale infrastructure |

## Related Decisions

- ADR-005: Streaming Architecture
- ADR-009: GPU Inference Scaling Strategy
- ADR-012: Agent Orchestration Framework

## References

- [LiveKit Documentation](https://docs.livekit.io/)
- [LiveKit Agents Framework](https://docs.livekit.io/agents/)
- [LiveKit GitHub](https://github.com/livekit)
- [WebRTC Specification](https://www.w3.org/TR/webrtc/)
- [SFU vs MCU vs Mesh](https://blog.livekit.io/sfu-mcu-mesh/)
- [OpenAI Realtime API](https://platform.openai.com/docs/guides/realtime) - Uses LiveKit patterns
