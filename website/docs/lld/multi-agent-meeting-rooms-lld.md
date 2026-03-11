---
sidebar_position: 6
title: "Multi-Agent Meeting Rooms"
---

# Multi-Agent Meeting Rooms - Low-Level Design

**Document ID:** LLD-MA-001  
**Version:** 1.0  
**Status:** Draft  
**Date:** 2025-03-12  
**Author:** Sawt AI Engineering Team  

---

## Table of Contents

1. [Feature Overview](#1-feature-overview)
2. [Meeting Room Architecture](#2-meeting-room-architecture)
3. [Meeting Room Configuration Model](#3-meeting-room-configuration-model)
4. [Meeting Lifecycle](#4-meeting-lifecycle)
5. [Turn-Taking Orchestration](#5-turn-taking-orchestration)
6. [Real-Time Audio Pipeline](#6-real-time-audio-pipeline)
7. [Agent Context Management](#7-agent-context-management)
8. [LiveKit Room Configuration](#8-livekit-room-configuration)
9. [Meeting Features](#9-meeting-features)
10. [Post-Meeting Outputs](#10-post-meeting-outputs)
11. [API Endpoints](#11-api-endpoints)
12. [Use Case Flows](#12-use-case-flows)
13. [Scaling Considerations](#13-scaling-considerations)
14. [Metering & Billing](#14-metering--billing)

---

## 1. Feature Overview

### 1.1 Concept

Multi-Agent Meeting Rooms represent Sawt AI's flagship differentiator - a revolutionary approach to AI collaboration that enables users to create virtual meeting spaces where multiple AI agents with distinct expertise, personas, and voices engage in real-time audio discussions. Unlike traditional single-agent interactions, this feature creates dynamic, multi-perspective conversations that mirror human advisory boards, expert panels, or collaborative brainstorming sessions.

### 1.2 Key Differentiators

| Competitor | Their Approach | Sawt AI Advantage |
|------------|----------------|-------------------|
| **ElevenLabs** | Agent-to-agent transfer only | True collaborative multi-agent discussions with turn-taking and synthesis |
| **NotebookLM** | Pre-generated, non-interactive | Real-time, interactive, user-participatory discussions |
| **OpenAI/ChatGPT** | Single conversation thread | Multiple specialized agents with distinct knowledge bases |
| **Google NotebookLM** | Static audio overviews | Live, adaptive conversations with user intervention |

### 1.3 Core Value Propositions

1. **Multi-Perspective Analysis**: Get insights from CFO, Legal, Marketing, and Operations simultaneously
2. **Synthesis & Debate**: Agents can disagree, challenge each other, and reach consensus
3. **Arabic-First**: Native Arabic support with regional dialect understanding
4. **Real-Time Collaboration**: User participates actively, not just observes
5. **Knowledge Integration**: Each agent accesses specific knowledge bases
6. **Voice Diversity**: Distinct voices for each agent for natural conversation flow

### 1.4 Target Use Cases

- **Business Strategy**: Board-level advisory with domain experts
- **Medical Consultation**: Multi-specialist second opinions
- **Education**: Tutoring with subject matter experts
- **Content Creation**: Podcast generation with co-hosts
- **Legal Analysis**: Multi-jurisdiction legal reviews
- **Research**: Cross-disciplinary academic discussions

---

## 2. Meeting Room Architecture

### 2.1 System Component Diagram

```mermaid
flowchart TB
    subgraph Client["Client Layer"]
        WebApp["Sawt AI Web App<br/>(React + LiveKit SDK)"]
        MobileApp["Mobile App<br/>(React Native)"]
    end

    subgraph API["API Gateway"]
        Gateway["API Gateway<br/>(Authentication, Rate Limiting)"]
    end

    subgraph Core["Meeting Room Core Services"]
        MRM["Meeting Room Manager<br/>(CRUD, Lifecycle)"]
        MO["Meeting Orchestrator<br/>(Turn-taking, Coordination)"]
        APM["Agent Pool Manager<br/>(Agent Instance Management)"]
        LKM["LiveKit Room Manager<br/>(Room & Track Management)"]
    end

    subgraph AI["AI Services"]
        STT["STT Service<br/>(Whisper / Azure)"]
        TTS["TTS Service<br/>(ElevenLabs / Azure)"]
        LLM["LLM Router<br/>(OpenAI / Anthropic / Local)"]
        TS["Transcript Service<br/>(Real-time Aggregation)"]
        SE["Summary Engine<br/>(Post-meeting Analysis)"]
    end

    subgraph Storage["Storage & Data"]
        DB[("PostgreSQL<br/>(Room Config, Metadata)")]
        Redis[("Redis<br/>(Session State, Caching)")]
        S3[("Object Storage<br/>(Recordings, Transcripts)")]
        KB[("Knowledge Base<br/>(Agent-specific RAG)")]
    end

    subgraph External["External Services"]
        LiveKit["LiveKit Cloud<br/>(Real-time Media)"]
        Billing["Billing Service<br/>(Credit Consumption)"]
    end

    WebApp --> Gateway
    MobileApp --> Gateway
    Gateway --> MRM
    Gateway --> MO
    
    MRM --> DB
    MRM --> Redis
    
    MO --> APM
    MO --> LKM
    MO --> TS
    MO --> LLM
    
    APM --> LLM
    APM --> KB
    APM --> STT
    APM --> TTS
    
    LKM --> LiveKit
    LKM --> SE
    
    TS --> Redis
    TS --> S3
    
    SE --> S3
    SE --> DB
    
    MO --> Billing
    
    style Core fill:#e1f5fe
    style AI fill:#f3e5f5
    style Storage fill:#e8f5e9
```

### 2.2 Component Responsibilities

#### Meeting Room Manager (MRM)
- **Purpose**: Handle CRUD operations for meeting room configurations
- **Responsibilities**:
  - Create, read, update, delete meeting room definitions
  - Validate agent configurations and knowledge base associations
  - Manage room templates and presets
  - Handle room metadata and permissions

#### Meeting Orchestrator (MO)
- **Purpose**: Central coordinator for active meeting sessions
- **Responsibilities**:
  - Manage meeting lifecycle state transitions
  - Execute turn-taking algorithms based on discussion mode
  - Coordinate agent responses and topic management
  - Handle user interventions and commands
  - Monitor meeting health and timeouts

#### Agent Pool Manager (APM)
- **Purpose**: Initialize and manage AI agent instances per meeting
- **Responsibilities**:
  - Spawn N agent instances based on room configuration
  - Maintain agent-specific contexts and knowledge base connections
  - Route audio/text to appropriate agent processors
  - Handle agent lifecycle (init, pause, resume, terminate)
  - Manage GPU/CPU resource allocation per agent

#### LiveKit Room Manager (LKM)
- **Purpose**: Manage LiveKit room infrastructure
- **Responsibilities**:
  - Create LiveKit rooms with appropriate settings
  - Generate connection tokens for user and agents
  - Manage audio track publication and subscription
  - Handle room events (joins, leaves, track changes)
  - Configure recording and egress

#### Transcript Service (TS)
- **Purpose**: Real-time transcription and aggregation
- **Responsibilities**:
  - Transcribe all audio streams in real-time
  - Attribute utterances to speakers (user or specific agents)
  - Maintain synchronized transcript with timestamps
  - Provide transcript streaming to clients
  - Store structured transcript data

#### Summary Engine (SE)
- **Purpose**: Post-meeting analysis and summarization
- **Responsibilities**:
  - Generate meeting summaries with key points
  - Extract action items and decisions
  - Identify disagreements and consensus areas
  - Create topic flow visualization
  - Generate meeting analytics

#### Recording Service (RS)
- **Purpose**: Capture full meeting audio
- **Responsibilities**:
  - Initiate composite recording via LiveKit Egress
  - Store recordings in object storage
  - Generate per-agent audio tracks
  - Handle recording lifecycle and retention

---

## 3. Meeting Room Configuration Model

### 3.1 JSON Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "MeetingRoomConfiguration",
  "type": "object",
  "required": ["room_id", "name", "agents", "discussion_mode", "language"],
  "properties": {
    "room_id": {
      "type": "string",
      "pattern": "^mr_[a-zA-Z0-9_-]+$",
      "description": "Unique identifier for the meeting room"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "description": "Human-readable room name"
    },
    "description": {
      "type": "string",
      "maxLength": 2000,
      "description": "Detailed description of meeting purpose"
    },
    "created_by": {
      "type": "string",
      "description": "User ID of room creator"
    },
    "created_at": {
      "type": "string",
      "format": "date-time"
    },
    "updated_at": {
      "type": "string",
      "format": "date-time"
    },
    "agents": {
      "type": "array",
      "minItems": 1,
      "maxItems": 8,
      "items": {
        "$ref": "#/definitions/AgentConfiguration"
      }
    },
    "moderator": {
      "$ref": "#/definitions/ModeratorConfiguration"
    },
    "discussion_mode": {
      "type": "string",
      "enum": ["moderated", "round_robin", "free_form", "user_directed"],
      "description": "Turn-taking strategy for the meeting"
    },
    "max_duration_minutes": {
      "type": "integer",
      "minimum": 5,
      "maximum": 240,
      "default": 60
    },
    "language": {
      "type": "string",
      "enum": ["ar-SA", "ar-AE", "ar-EG", "en-US", "en-GB"],
      "default": "ar-SA"
    },
    "dialect_preference": {
      "type": "string",
      "enum": ["gulf", "egyptian", "levantine", "maghrebi", "modern_standard"],
      "default": "gulf"
    },
    "recording_enabled": {
      "type": "boolean",
      "default": true
    },
    "transcript_enabled": {
      "type": "boolean",
      "default": true
    },
    "auto_summarize": {
      "type": "boolean",
      "default": true
    },
    "visibility": {
      "type": "string",
      "enum": ["private", "organization", "shared"],
      "default": "private"
    },
    "allowed_users": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "User IDs allowed to join this meeting room"
    },
    "tags": {
      "type": "array",
      "items": {
        "type": "string"
      }
    }
  },
  "definitions": {
    "AgentConfiguration": {
      "type": "object",
      "required": ["agent_id", "persona", "voice_id"],
      "properties": {
        "agent_id": {
          "type": "string",
          "pattern": "^ag_[a-zA-Z0-9_-]+$"
        },
        "name": {
          "type": "string",
          "description": "Display name for the agent"
        },
        "persona": {
          "type": "string",
          "maxLength": 1000,
          "description": "Detailed persona description"
        },
        "expertise": {
          "type": "string",
          "maxLength": 2000,
          "description": "Comma-separated areas of expertise"
        },
        "voice_id": {
          "type": "string",
          "description": "Reference to voice configuration"
        },
        "voice_settings": {
          "type": "object",
          "properties": {
            "stability": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "similarity_boost": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "speed": {
              "type": "number",
              "minimum": 0.5,
              "maximum": 2.0,
              "default": 1.0
            }
          }
        },
        "llm": {
          "type": "object",
          "required": ["provider", "model"],
          "properties": {
            "provider": {
              "type": "string",
              "enum": ["openai", "anthropic", "google", "local"]
            },
            "model": {
              "type": "string"
            },
            "temperature": {
              "type": "number",
              "minimum": 0,
              "maximum": 2,
              "default": 0.7
            },
            "max_tokens": {
              "type": "integer",
              "default": 2048
            }
          }
        },
        "knowledge_base_ids": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "IDs of knowledge bases this agent can access"
        },
        "system_prompt": {
          "type": "string",
          "maxLength": 5000,
          "description": "Custom system prompt override"
        },
        "behavior": {
          "type": "object",
          "properties": {
            "communication_style": {
              "type": "string",
              "enum": ["analytical", "creative", "diplomatic", "direct", "supportive", "challenging"]
            },
            "assertiveness": {
              "type": "number",
              "minimum": 0,
              "maximum": 1,
              "description": "Likelihood to volunteer opinions (0=passive, 1=aggressive)"
            },
            "interruption_tolerance": {
              "type": "number",
              "minimum": 0,
              "maximum": 1,
              "description": "How much the agent tolerates being interrupted"
            },
            "conciseness": {
              "type": "number",
              "minimum": 0,
              "maximum": 1,
              "description": "0=verbose, 1=extremely concise"
            }
          }
        },
        "avatar_url": {
          "type": "string",
          "format": "uri"
        },
        "color": {
          "type": "string",
          "pattern": "^#[0-9A-Fa-f]{6}$",
          "description": "Hex color for UI representation"
        }
      }
    },
    "ModeratorConfiguration": {
      "type": "object",
      "properties": {
        "enabled": {
          "type": "boolean",
          "default": false
        },
        "agent_index": {
          "type": "integer",
          "minimum": 0,
          "description": "Index in agents array to use as moderator"
        },
        "style": {
          "type": "string",
          "enum": ["structured", "flexible", "time_boxed", "socratic"],
          "default": "structured"
        },
        "custom_prompt": {
          "type": "string",
          "description": "Additional instructions for moderator behavior"
        }
      }
    }
  }
}
```

### 3.2 Configuration Example

```json
{
  "room_id": "mr_q3_strategy_2025",
  "name": "Q3 Strategy Review - Advisory Board",
  "description": "Multi-perspective strategic planning session for Q3 2025. Financial projections, legal compliance review, and marketing campaign alignment.",
  "created_by": "user_ceo_001",
  "created_at": "2025-03-12T10:00:00Z",
  "updated_at": "2025-03-12T10:00:00Z",
  "agents": [
    {
      "agent_id": "ag_cfo_sarah",
      "name": "Sarah (CFO)",
      "persona": "Chief Financial Officer with 20 years experience in SaaS companies. Conservative, data-driven, focused on sustainable growth and risk management. Speaks with authority but respects other perspectives.",
      "expertise": "Financial analysis, budgeting, revenue forecasting, cash flow management, investment evaluation, SaaS metrics",
      "voice_id": "voice_professional_female_ar",
      "voice_settings": {
        "stability": 0.8,
        "similarity_boost": 0.7,
        "speed": 0.95
      },
      "llm": {
        "provider": "openai",
        "model": "gpt-4o",
        "temperature": 0.6,
        "max_tokens": 2048
      },
      "knowledge_base_ids": ["kb_q3_financials", "kb_budget_2025"],
      "behavior": {
        "communication_style": "analytical",
        "assertiveness": 0.7,
        "interruption_tolerance": 0.4,
        "conciseness": 0.6
      },
      "color": "#2E7D32"
    },
    {
      "agent_id": "ag_legal_ahmed",
      "name": "Ahmed (Legal Counsel)",
      "persona": "Senior legal counsel specializing in technology and data privacy law. Cautious, thorough, always considers regulatory implications. Gulf region expertise.",
      "expertise": "Saudi data protection law, GDPR compliance, contract law, IP protection, regulatory affairs, risk assessment",
      "voice_id": "voice_authoritative_male_ar",
      "voice_settings": {
        "stability": 0.9,
        "similarity_boost": 0.8,
        "speed": 0.9
      },
      "llm": {
        "provider": "anthropic",
        "model": "claude-3-5-sonnet-20241022",
        "temperature": 0.5,
        "max_tokens": 2048
      },
      "knowledge_base_ids": ["kb_saudipdpl", "kb_contracts_2025"],
      "behavior": {
        "communication_style": "diplomatic",
        "assertiveness": 0.5,
        "interruption_tolerance": 0.6,
        "conciseness": 0.7
      },
      "color": "#1565C0"
    },
    {
      "agent_id": "ag_marketing_layla",
      "name": "Layla (CMO)",
      "persona": "Chief Marketing Officer with creative energy and deep understanding of Arab consumer behavior. Enthusiastic about brand storytelling and digital transformation.",
      "expertise": "Brand strategy, digital marketing, consumer behavior, social media, content strategy, market research, Arabic copywriting",
      "voice_id": "voice_energetic_female_ar",
      "voice_settings": {
        "stability": 0.7,
        "similarity_boost": 0.75,
        "speed": 1.05
      },
      "llm": {
        "provider": "openai",
        "model": "gpt-4o",
        "temperature": 0.8,
        "max_tokens": 2048
      },
      "knowledge_base_ids": ["kb_marketing_plans", "kb_brand_guidelines"],
      "behavior": {
        "communication_style": "creative",
        "assertiveness": 0.8,
        "interruption_tolerance": 0.3,
        "conciseness": 0.4
      },
      "color": "#C62828"
    },
    {
      "agent_id": "ag_ops_khalid",
      "name": "Khalid (COO)",
      "persona": "Chief Operations Officer focused on execution and operational excellence. Pragmatic, process-oriented, bridge between strategy and implementation.",
      "expertise": "Operations management, supply chain, team scaling, process optimization, project management, resource allocation",
      "voice_id": "voice_pragmatic_male_ar",
      "voice_settings": {
        "stability": 0.75,
        "similarity_boost": 0.7,
        "speed": 1.0
      },
      "llm": {
        "provider": "openai",
        "model": "gpt-4o-mini",
        "temperature": 0.6,
        "max_tokens": 2048
      },
      "knowledge_base_ids": ["kb_operations", "kb_team_structure"],
      "behavior": {
        "communication_style": "direct",
        "assertiveness": 0.6,
        "interruption_tolerance": 0.5,
        "conciseness": 0.8
      },
      "color": "#F57C00"
    }
  ],
  "moderator": {
    "enabled": true,
    "agent_index": 0,
    "style": "structured",
    "custom_prompt": "Ensure each major topic gets balanced input from all advisors. Call on quiet participants if they haven't contributed in the last 3 turns."
  },
  "discussion_mode": "moderated",
  "max_duration_minutes": 90,
  "language": "ar-SA",
  "dialect_preference": "gulf",
  "recording_enabled": true,
  "transcript_enabled": true,
  "auto_summarize": true,
  "visibility": "organization",
  "allowed_users": ["user_ceo_001", "user_ea_002"],
  "tags": ["strategy", "q3-2025", "advisory-board"]
}
```

---

## 4. Meeting Lifecycle

### 4.1 State Diagram

```mermaid
stateDiagram-v2
    [*] --> Created: Create Room
    
    Created --> Configuring: Add Agents
    Created --> Ready: Quick Start
    
    Configuring --> Configuring: Update Config
    Configuring --> Ready: Configuration Complete
    Configuring --> Created: Remove All Agents
    
    Ready --> Starting: Start Session
    Ready --> Configuring: Edit Configuration
    Ready --> Archived: Archive Room
    
    Starting --> Active: All Agents Ready
    Starting --> Ready: Start Failed
    Starting --> Ending: Cancel Start
    
    Active --> Active: Continue Discussion
    Active --> Paused: Pause Meeting
    Active --> Ending: End Meeting
    Active --> Ending: Max Duration Reached
    Active --> Ending: Error/Disconnect
    
    Paused --> Active: Resume Meeting
    Paused --> Ending: End Meeting
    
    Ending --> Completed: Cleanup Complete
    Ending --> Completed: Recording Saved
    
    Completed --> Ready: Prepare Next Session
    Completed --> Archived: Archive
    
    Archived --> [*]: Delete Room
    Archived --> Ready: Unarchive
    
    note right of Created
        Room configuration initialized
        No active session
    end note
    
    note right of Active
        Real-time discussion in progress
        Turn-taking active
        Recording/transcription running
    end note
    
    note right of Completed
        Post-processing: summary,
        analytics, action items
    end note
```

### 4.2 State Transitions & Triggers

| Transition | Trigger | Actions |
|------------|---------|---------|
| **Created → Configuring** | User adds first agent | Validate agent config, allocate agent slots |
| **Configuring → Ready** | Configuration validation passes | Pre-warm LLM connections, validate knowledge bases |
| **Ready → Starting** | User clicks "Start Meeting" | Create LiveKit room, spawn agent instances, initialize contexts |
| **Starting → Active** | All agents initialized, user joined | Begin turn-taking, start recording, enable transcription |
| **Active → Paused** | User pauses or network issue | Pause agent processing, maintain context, notify participants |
| **Active → Ending** | User ends, timeout, or error | Signal end to agents, finalize transcription, stop recording |
| **Ending → Completed** | Cleanup finished, files saved | Generate summary, compute analytics, notify user |
| **Completed → Ready** | User prepares for next session | Reset session state, keep room configuration |

### 4.3 Session State Management

```mermaid
flowchart LR
    subgraph RedisState["Redis Session State"]
        SessionID["session:{id}"]
        subgraph Fields["Hash Fields"]
            Status["status: active"]
            RoomID["room_id: mr_xxx"]
            StartedAt["started_at: timestamp"]
            CurrentSpeaker["current_speaker: ag_xxx"]
            CurrentTopic["current_topic: string"]
            TurnQueue["turn_queue: [ag_ids]"]
            TranscriptPtr["transcript_ptr: offset"]
            Participants["participants: json"]
        end
    end
    
    subgraph PubSub["Redis Pub/Sub"]
        Events["session:{id}:events"]
        Commands["session:{id}:commands"]
    end
    
    SessionID --> Fields
    SessionID --> PubSub
```

---

## 5. Turn-Taking Orchestration

### 5.1 Discussion Modes Overview

```mermaid
flowchart TB
    subgraph Modes["Discussion Modes"]
        direction TB
        
        subgraph Moderated["Moderated Mode"]
            M1["Moderator Agent Controls Flow"]
            M2["Asks Each Agent for Input"]
            M3["Manages Topic Transitions"]
            M1 --> M2 --> M3
        end
        
        subgraph RoundRobin["Round-Robin Mode"]
            R1["Fixed Speaking Order"]
            R2["Predictable Turn Sequence"]
            R3["Equal Speaking Time"]
            R1 --> R2 --> R3
        end
        
        subgraph FreeForm["Free-Form Mode"]
            F1["Agents Can 'Raise Hand'"]
            F2["Relevance Scoring"]
            F3["Natural Conversation Flow"]
            F1 --> F2 --> F3
        end
        
        subgraph UserDirected["User-Directed Mode"]
            U1["User Explicitly Calls Agents"]
            U2["'What Does Legal Think?'"]
            U3["User Controls Flow"]
            U1 --> U2 --> U3
        end
    end
```

### 5.2 Turn-Taking Algorithm Flow

```mermaid
flowchart TD
    Start["Turn Complete / Silence Detected"] --> CheckMode{"Discussion Mode?"}
    
    CheckMode -->|Moderated| ModeratedFlow["Get Moderator Decision"]
    CheckMode -->|Round-Robin| RRFlow["Next in Queue"]
    CheckMode -->|Free-Form| FreeFlow["Collect Agent Interest"]
    CheckMode -->|User-Directed| UserFlow["Wait for User Input"]
    
    ModeratedFlow --> ModDecide{"Moderator Decision"}
    ModDecide -->|Call Specific Agent| SelectAgent["Select Agent"]
    ModDecide -->|Open Floor| CollectInterest["Collect Interest Scores"]
    ModDecide -->|Topic Change| UpdateTopic["Update Topic"] --> CollectInterest
    
    RRFlow --> GetNext["Get Next Agent in Round"] --> SelectAgent
    
    FreeFlow --> ScoreRelevance["Score Relevance for Each Agent"]
    ScoreRelevance --> FilterInterested["Filter: Score > Threshold"]
    FilterInterested --> SortByScore["Sort by Score Desc"]
    SortByScore --> CheckConflicts{"Multiple High Scores?"}
    CheckConflicts -->|Yes| ResolveConflict["Apply Conflict Resolution"]
    CheckConflicts -->|No| SelectAgent
    ResolveConflict --> SelectAgent
    
    UserFlow --> UserCommand{"User Command Type"}
    UserCommand -->|Direct Agent| SelectAgent
    UserCommand -->|Open Discussion| CollectInterest
    UserCommand -->|Change Topic| UpdateTopic
    
    CollectInterest --> ScoreRelevance
    
    SelectAgent --> GrantTurn["Grant Turn to Agent"]
    GrantTurn --> StartTimeout["Start Max Turn Timer"]
    StartTimeout --> AgentSpeaks["Agent Generates Response"]
    AgentSpeaks --> PublishAudio["Publish Audio to LiveKit"]
    PublishAudio --> UpdateContext["Update All Agent Contexts"]
    UpdateContext --> WaitComplete["Wait for Turn Complete"]
    WaitComplete --> Start
    
    StartTimeout --> InterruptCheck{"Interrupt?"}
    InterruptCheck -->|User Interrupt| HandleInterrupt["Handle Interrupt"] --> Start
    InterruptCheck -->|Agent Request Floor| QueueRequest["Queue Floor Request"] --> AgentSpeaks
    
    style SelectAgent fill:#e1f5fe
    style GrantTurn fill:#f3e5f5
```

### 5.3 Detailed Pseudocode

```python
class TurnTakingOrchestrator:
    """
    Central orchestrator for managing turns in multi-agent meetings.
    """
    
    def __init__(self, session_id: str, config: MeetingConfig):
        self.session_id = session_id
        self.config = config
        self.mode = config.discussion_mode
        self.moderator = config.moderator if config.moderator.enabled else None
        self.agents = {a.agent_id: a for a in config.agents}
        self.current_speaker = None
        self.turn_queue = []
        self.topic_history = []
        self.current_topic = None
        self.silence_timer = None
        self.max_turn_duration = 120  # seconds
        
    async def on_turn_complete(self, completed_agent_id: str = None):
        """
        Called when an agent finishes speaking or when silence is detected.
        Determines who speaks next based on discussion mode.
        """
        self.current_speaker = None
        
        # Cancel any pending silence detection
        if self.silence_timer:
            self.silence_timer.cancel()
        
        # Route to mode-specific handler
        if self.mode == "moderated":
            next_agent = await self._handle_moderated_turn(completed_agent_id)
        elif self.mode == "round_robin":
            next_agent = await self._handle_round_robin_turn(completed_agent_id)
        elif self.mode == "free_form":
            next_agent = await self._handle_free_form_turn()
        elif self.mode == "user_directed":
            next_agent = await self._handle_user_directed_turn()
        else:
            raise ValueError(f"Unknown discussion mode: {self.mode}")
        
        if next_agent:
            await self._grant_turn(next_agent)
        else:
            # No agent selected, start silence detection
            await self._start_silence_detection()
    
    async def _handle_moderated_turn(self, previous_agent_id: str) -> Optional[str]:
        """
        Moderated mode: Moderator agent decides who speaks next.
        """
        moderator_id = self.config.agents[self.moderator.agent_index].agent_id
        
        # Build context for moderator decision
        context = {
            "previous_speaker": previous_agent_id,
            "current_topic": self.current_topic,
            "topic_history": self.topic_history[-5:],
            "agents": [
                {
                    "id": a.agent_id,
                    "name": a.name,
                    "expertise": a.expertise,
                    "last_spoke": self._get_last_spoke_time(a.agent_id)
                }
                for a in self.config.agents
            ],
            "moderator_style": self.moderator.style
        }
        
        # Ask moderator who should speak next
        moderator_response = await self._query_agent(
            agent_id=moderator_id,
            query_type="moderator_decision",
            context=context
        )
        
        decision = moderator_response.get("decision")
        
        if decision == "call_agent":
            target_agent = moderator_response.get("target_agent_id")
            if target_agent in self.agents:
                return target_agent
        
        elif decision == "open_floor":
            # Moderator opens floor, use relevance scoring
            return await self._select_by_relevance()
        
        elif decision == "topic_transition":
            new_topic = moderator_response.get("new_topic")
            self._update_topic(new_topic)
            return await self._select_by_relevance()
        
        elif decision == "synthesize":
            # Moderator wants to summarize before continuing
            await self._request_moderator_synthesis()
            return moderator_id
        
        # Default: moderator speaks
        return moderator_id
    
    async def _handle_round_robin_turn(self, previous_agent_id: str) -> str:
        """
        Round-robin mode: Each agent speaks in fixed order.
        """
        agent_ids = [a.agent_id for a in self.config.agents]
        
        if not previous_agent_id:
            # First turn, start with first agent
            return agent_ids[0]
        
        # Find next agent in rotation
        try:
            current_index = agent_ids.index(previous_agent_id)
            next_index = (current_index + 1) % len(agent_ids)
            return agent_ids[next_index]
        except ValueError:
            # Previous speaker not in list, start from beginning
            return agent_ids[0]
    
    async def _handle_free_form_turn(self) -> Optional[str]:
        """
        Free-form mode: Agents volunteer based on relevance.
        """
        return await self._select_by_relevance(min_score=0.3)
    
    async def _handle_user_directed_turn(self) -> Optional[str]:
        """
        User-directed mode: Wait for explicit user command.
        """
        # Set state to waiting for user
        await self._set_state("waiting_for_user")
        
        # Wait for user command (with timeout)
        try:
            user_command = await asyncio.wait_for(
                self._wait_for_user_command(),
                timeout=30.0
            )
            
            if user_command["type"] == "direct_agent":
                return user_command["agent_id"]
            
            elif user_command["type"] == "open_discussion":
                return await self._select_by_relevance()
            
            elif user_command["type"] == "change_topic":
                self._update_topic(user_command["topic"])
                return await self._select_by_relevance()
            
        except asyncio.TimeoutError:
            # User didn't respond, prompt them
            await self._prompt_user_for_direction()
            return None
        
        return None
    
    async def _select_by_relevance(self, min_score: float = 0.0) -> Optional[str]:
        """
        Score each agent's relevance to current topic and select the highest.
        """
        # Query all agents in parallel for relevance scores
        relevance_tasks = [
            self._score_agent_relevance(agent_id)
            for agent_id in self.agents.keys()
        ]
        
        scores = await asyncio.gather(*relevance_tasks)
        
        # Filter by minimum score
        qualified = [
            (agent_id, score, reasoning)
            for agent_id, score, reasoning in scores
            if score >= min_score
        ]
        
        if not qualified:
            return None
        
        # Sort by score descending
        qualified.sort(key=lambda x: x[1], reverse=True)
        
        # Check for conflicts (multiple agents with similar high scores)
        if len(qualified) >= 2:
            top_score = qualified[0][1]
            second_score = qualified[1][1]
            
            if top_score - second_score < 0.15:  # Within 15%
                # Conflict resolution: consider who spoke least recently
                return self._resolve_conflict(qualified[:2])
        
        return qualified[0][0]
    
    async def _score_agent_relevance(self, agent_id: str) -> Tuple[str, float, str]:
        """
        Ask an agent to score how relevant they are to the current topic.
        Returns: (agent_id, score 0-1, reasoning)
        """
        agent = self.agents[agent_id]
        
        context = {
            "current_topic": self.current_topic,
            "recent_transcript": await self._get_recent_transcript(turns=3),
            "agent_expertise": agent.expertise,
            "agent_persona": agent.persona,
            "last_contribution": self._get_last_spoke_time(agent_id)
        }
        
        response = await self._query_agent(
            agent_id=agent_id,
            query_type="relevance_score",
            context=context
        )
        
        score = float(response.get("relevance_score", 0.0))
        reasoning = response.get("reasoning", "")
        
        # Adjust score based on agent assertiveness
        adjusted_score = self._apply_assertiveness(score, agent.behavior.assertiveness)
        
        # Penalize agents who spoke recently
        time_since_last = self._time_since_last_spoke(agent_id)
        if time_since_last < 60:  # Spoke in last minute
            adjusted_score *= 0.5
        
        return (agent_id, min(1.0, max(0.0, adjusted_score)), reasoning)
    
    def _resolve_conflict(self, top_agents: List[Tuple]) -> str:
        """
        Resolve when multiple agents have similar relevance scores.
        Consider: time since last spoke, assertiveness, moderator preference.
        """
        agent1_id, score1, _ = top_agents[0]
        agent2_id, score2, _ = top_agents[1]
        
        time1 = self._time_since_last_spoke(agent1_id)
        time2 = self._time_since_last_spoke(agent2_id)
        
        # Give priority to agent who hasn't spoken in longer
        if time1 > time2 + 30:  # 30 second difference
            return agent1_id
        elif time2 > time1 + 30:
            return agent2_id
        
        # Otherwise, use assertiveness as tiebreaker
        assert1 = self.agents[agent1_id].behavior.assertiveness
        assert2 = self.agents[agent2_id].behavior.assertiveness
        
        if assert1 > assert2 + 0.2:
            return agent1_id
        elif assert2 > assert1 + 0.2:
            return agent2_id
        
        # Final tiebreaker: random
        return random.choice([agent1_id, agent2_id])
    
    async def _grant_turn(self, agent_id: str):
        """
        Grant the speaking turn to an agent.
        """
        self.current_speaker = agent_id
        
        # Notify all participants
        await self._publish_event({
            "type": "turn_granted",
            "agent_id": agent_id,
            "agent_name": self.agents[agent_id].name,
            "timestamp": datetime.utcnow().isoformat()
        })
        
        # Start turn timer
        self.turn_timer = asyncio.create_task(
            self._turn_timeout_handler(agent_id)
        )
        
        # Generate agent response
        await self._request_agent_response(agent_id)
    
    async def handle_user_interrupt(self, user_id: str):
        """
        Handle when user interrupts current speaker.
        """
        if self.current_speaker:
            # Notify current agent of interruption
            await self._notify_interruption(
                agent_id=self.current_speaker,
                interrupted_by="user"
            )
            
            # Cancel current turn
            if self.turn_timer:
                self.turn_timer.cancel()
            
            self.current_speaker = None
            
            # User now has the floor
            await self._set_state("user_speaking")
    
    async def handle_agent_floor_request(self, agent_id: str):
        """
        Handle when an agent requests the floor during another's turn.
        """
        if self.mode == "free_form":
            # Queue the request for after current turn
            self.turn_queue.append({
                "agent_id": agent_id,
                "request_time": datetime.utcnow(),
                "priority": self.agents[agent_id].behavior.assertiveness
            })
            
            # Notify agent their request is queued
            await self._publish_event({
                "type": "floor_request_queued",
                "agent_id": agent_id
            })
    
    async def _start_silence_detection(self):
        """
        Start timer to detect silence and prompt discussion.
        """
        async def silence_handler():
            await asyncio.sleep(3.0)  # 3 seconds of silence
            
            # If still no speaker, prompt moderator or random agent
            if not self.current_speaker:
                if self.moderator:
                    moderator_id = self.config.agents[self.moderator.agent_index].agent_id
                    await self._grant_turn(moderator_id)
                else:
                    # Pick least-recent speaker
                    agent_id = self._get_least_recent_speaker()
                    await self._grant_turn(agent_id)
        
        self.silence_timer = asyncio.create_task(silence_handler())
    
    async def _turn_timeout_handler(self, agent_id: str):
        """
        Handle maximum turn duration timeout.
        """
        await asyncio.sleep(self.max_turn_duration)
        
        if self.current_speaker == agent_id:
            # Force end of turn
            await self._request_agent_wrap_up(agent_id)
            await self.on_turn_complete(agent_id)
```

### 5.4 Relevance Scoring Prompt Template

```python
RELEVANCE_SCORING_PROMPT = """
You are {agent_name}, a {agent_persona}.

Your expertise: {agent_expertise}

Current discussion topic: {current_topic}

Recent conversation:
{recent_transcript}

Rate your relevance to the current discussion on a scale of 0.0 to 1.0:
- 0.0: Not relevant at all
- 0.3: Somewhat relevant
- 0.5: Moderately relevant
- 0.7: Highly relevant
- 1.0: Essential expertise needed

Consider:
1. Does the current topic align with your expertise?
2. Do you have unique insights to contribute?
3. Have you already contributed significantly to this topic?
4. Would your perspective add value to the discussion?

Respond in JSON format:
{{
    "relevance_score": 0.0-1.0,
    "reasoning": "Brief explanation of your rating",
    "suggested_contribution": "What you would say if given the floor"
}}
"""
```

---

## 6. Real-Time Audio Pipeline

### 6.1 Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    participant User as User Client
    participant LK as LiveKit Room
    participant MO as Meeting Orchestrator
    participant STT as STT Service
    participant TS as Transcript Service
    participant Agents as Agent Pool
    participant LLM as LLM Router
    participant TTS as TTS Service
    
    Note over User,TTS: Meeting Active - User's Turn
    
    User->>LK: Publish Audio Track
    LK->>STT: Stream Audio
    STT->>STT: Transcribe Speech
    STT->>TS: Send Transcript Segment
    TS->>TS: Add Speaker Label + Timestamp
    TS->>MO: Broadcast: User Spoke
    TS->>User: Update Live Transcript
    
    MO->>Agents: Distribute Transcript to All Agents
    
    par Parallel Agent Processing
        Agents->>LLM: Agent 1: Generate Response + Relevance
        Agents->>LLM: Agent 2: Generate Response + Relevance
        Agents->>LLM: Agent N: Generate Response + Relevance
    end
    
    LLM-->>Agents: Return (response, relevance_score)
    Agents->>MO: Submit Response + Score
    
    MO->>MO: Apply Turn-Taking Algorithm
    MO->>MO: Select Highest Relevance Agent
    
    Note over MO: Agent X Selected to Speak
    
    MO->>Agents: Notify: Agent X Has Turn
    MO->>User: UI Update: Agent X Speaking
    
    Agents->>TTS: Agent X Response Text
    TTS->>TTS: Synthesize Speech
    TTS->>LK: Publish Audio Track
    LK->>User: Stream Audio
    
    TTS->>STT: Audio for Transcription
    STT->>TS: Transcribe Agent Speech
    TS->>TS: Add Speaker Label
    TS->>MO: Broadcast: Agent X Spoke
    TS->>User: Update Live Transcript
    
    MO->>Agents: Distribute Agent X's Speech
    
    Note over User,TTS: Cycle Repeats...
    
    User->>MO: Interrupt / Command
    MO->>Agents: Cancel Current Turn
    MO->>User: Grant Floor to User
```

### 6.2 Parallel Agent Processing Architecture

```mermaid
flowchart TB
    subgraph Input["Input Processing"]
        UserAudio["User Audio Stream"]
        STT["STT Engine"]
        Transcript["Transcript: 'What's our Q3 revenue forecast?'"]
    end
    
    subgraph Distribution["Context Distribution"]
        Broadcast["Broadcast to All Agents"]
    end
    
    subgraph ParallelAgents["Parallel Agent Processing"]
        subgraph Agent1["Agent 1: CFO"]
            A1Context["Update Context"]
            A1LLM["LLM Call"]
            A1Response["Response + 0.95 relevance"]
        end
        
        subgraph Agent2["Agent 2: Legal"]
            A2Context["Update Context"]
            A2LLM["LLM Call"]
            A2Response["Response + 0.30 relevance"]
        end
        
        subgraph Agent3["Agent 3: Marketing"]
            A3Context["Update Context"]
            A3LLM["LLM Call"]
            A3Response["Response + 0.70 relevance"]
        end
        
        subgraph AgentN["Agent N: Operations"]
            ANContext["Update Context"]
            ANLLM["LLM Call"]
            ANResponse["Response + 0.60 relevance"]
        end
    end
    
    subgraph Selection["Turn Selection"]
        Collect["Collect All Responses"]
        Score["Sort by Relevance"]
        Winner["Winner: CFO"]
    end
    
    subgraph Output["Output"]
        TTS["TTS: CFO Voice"]
        Audio["Audio Stream"]
    end
    
    UserAudio --> STT --> Transcript
    Transcript --> Broadcast
    Broadcast --> A1Context & A2Context & A3Context & ANContext
    A1Context --> A1LLM --> A1Response
    A2Context --> A2LLM --> A2Response
    A3Context --> A3LLM --> A3Response
    ANContext --> ANLLM --> ANResponse
    A1Response & A2Response & A3Response & ANResponse --> Collect
    Collect --> Score --> Winner
    Winner --> TTS --> Audio
    
    style Agent1 fill:#e8f5e9
    style Winner fill:#e8f5e9
```

### 6.3 Audio Pipeline Components

```mermaid
flowchart LR
    subgraph Capture["Audio Capture"]
        Mic["Microphone"]
        AEC["Acoustic Echo\nCancellation"]
        NS["Noise\nSuppression"]
        VAD["Voice Activity\nDetection"]
    end
    
    subgraph Processing["Processing"]
        STT["Speech-to-Text\n(Whisper/Azure)"]
        NLP["Natural Language\nUnderstanding"]
        Context["Context\nManagement"]
    end
    
    subgraph Generation["Response Generation"]
        LLM["LLM Inference"]
        Select["Agent\nSelection"]
    end
    
    subgraph Synthesis["Speech Synthesis"]
        TTS["Text-to-Speech\n(ElevenLabs/Azure)"]
        Prosody["Prosody\nAdjustment"]
    end
    
    subgraph Playback["Playback"]
        Mix["Audio\nMixing"]
        Speaker["Speaker/\nHeadphones"]
    end
    
    Mic --> AEC --> NS --> VAD
    VAD -->|Voice Detected| STT
    STT --> NLP --> Context
    Context --> LLM --> Select
    Select --> TTS --> Prosody
    Prosody --> Mix --> Speaker
    
    style Capture fill:#e3f2fd
    style Processing fill:#f3e5f5
    style Generation fill:#fff3e0
    style Synthesis fill:#e8f5e9
```

---

## 7. Agent Context Management

### 7.1 Context Architecture

```mermaid
flowchart TB
    subgraph Shared["Shared Context Layer"]
        FullTranscript["Full Conversation Transcript"]
        TopicHistory["Topic History & Transitions"]
        MeetingMetadata["Meeting Metadata\n(Duration, Mode, Participants)"]
    end
    
    subgraph Agent1["Agent 1: CFO Context"]
        A1Private["Private Context"]
        A1KB["Knowledge Base:\nFinancial Data"]
        A1Persona["Persona:\nAnalytical CFO"]
        A1Memory["Working Memory"]
    end
    
    subgraph Agent2["Agent 2: Legal Context"]
        A2Private["Private Context"]
        A2KB["Knowledge Base:\nLegal Documents"]
        A2Persona["Persona:\nCautious Counsel"]
        A2Memory["Working Memory"]
    end
    
    subgraph AgentN["Agent N: Context"]
        ANPrivate["Private Context"]
        ANKB["Knowledge Base"]
        ANPersona["Persona"]
        ANMemory["Working Memory"]
    end
    
    FullTranscript --> A1Memory & A2Memory & ANMemory
    TopicHistory --> A1Memory & A2Memory & ANMemory
    MeetingMetadata --> A1Memory & A2Memory & ANMemory
    
    A1KB --> A1Private
    A1Persona --> A1Private
    A1Memory --> A1Private
    
    A2KB --> A2Private
    A2Persona --> A2Private
    A2Memory --> A2Private
    
    ANKB --> ANPrivate
    ANPersona --> ANPrivate
    ANMemory --> ANPrivate
```

### 7.2 Context Window Management

```mermaid
flowchart LR
    subgraph LongMeeting["Long Meeting Context"]
        Old["Older Messages\n(Summarized)"]
        Recent["Recent Messages\n(Full Text)"]
        Current["Current Turn\n(In Progress)"]
    end
    
    subgraph Window["Sliding Window"]
        Summary["Running Summary\n(Condensed History)"]
        Full["Full Messages\n(Last 10 turns)"]
        Buffer["Current Buffer"]
    end
    
    Old -->|Summarize| Summary
    Recent -->|Include| Full
    Current -->|Add to| Buffer
    
    Summary -->|Combined| Context["Agent Context"]
    Full -->|Combined| Context
    Buffer -->|Combined| Context
```

### 7.3 Context Structure

```python
@dataclass
class AgentContext:
    """Context container for an individual agent in a meeting."""
    
    # Shared context (same for all agents)
    meeting_id: str
    session_id: str
    discussion_mode: str
    current_topic: Optional[str]
    topic_history: List[TopicTransition]
    
    # Sliding window transcript
    transcript_summary: str  # Condensed older conversation
    recent_transcript: List[TranscriptEntry]  # Last N turns (full)
    
    # Agent-specific context
    agent_id: str
    agent_config: AgentConfiguration
    
    # Knowledge base context (RAG results)
    knowledge_context: List[KnowledgeChunk]
    
    # Working memory
    key_points_raised: List[str]  # Points this agent has made
    agreements: List[str]  # What this agent agreed with
    disagreements: List[str]  # What this agent disagreed with
    pending_questions: List[str]  # Questions this agent wants to address
    
    # Inter-agent awareness
    other_agents: Dict[str, OtherAgentState]  # Track what others said
    
    def build_prompt(self) -> str:
        """Build the complete prompt for this agent."""
        return f"""
{self._build_persona_section()}

{self._build_knowledge_section()}

{self._build_meeting_context()}

{self._build_transcript_section()}

{self._build_inter_agent_awareness()}

{self._build_instructions()}
"""
    
    def _build_inter_agent_awareness(self) -> str:
        """Build section helping agent understand other participants."""
        awareness = "Other participants in this meeting:\n"
        for agent_id, state in self.other_agents.items():
            if agent_id != self.agent_id:
                awareness += f"- {state.name} ({state.role}): {state.last_contribution_summary}\n"
        return awareness
    
    def update_from_transcript(self, entry: TranscriptEntry):
        """Update context when new transcript entry arrives."""
        self.recent_transcript.append(entry)
        
        # Maintain window size
        if len(self.recent_transcript) > 10:
            # Summarize oldest entry and add to summary
            old_entry = self.recent_transcript.pop(0)
            self._add_to_summary(old_entry)
        
        # Update inter-agent tracking
        if entry.speaker_id != self.agent_id:
            self.other_agents[entry.speaker_id].last_contribution_summary = entry.summary
            self.other_agents[entry.speaker_id].last_spoke_at = entry.timestamp
```

---

## 8. LiveKit Room Configuration

### 8.1 Room Setup

```python
async def create_meeting_room(
    session_id: str,
    config: MeetingConfig
) -> LiveKitRoom:
    """Create and configure LiveKit room for multi-agent meeting."""
    
    room_options = RoomCreateOptions(
        name=f"sawt-meeting-{session_id}",
        empty_timeout=300,  # 5 minutes
        max_participants=len(config.agents) + 2,  # Agents + user + buffer
        
        # Recording configuration
        recording_options=RecordingOptions(
            enabled=config.recording_enabled,
            track_source=TrackSource.MICROPHONE,
            file_output=FileOutput(
                filepath=f"recordings/{session_id}/{session_id}.mp4"
            )
        ),
        
        # Room metadata
        metadata=json.dumps({
            "session_id": session_id,
            "room_id": config.room_id,
            "language": config.language,
            "agent_count": len(config.agents),
            "created_at": datetime.utcnow().isoformat()
        })
    )
    
    room = await livekit_client.create_room(room_options)
    
    # Configure egress for composite recording
    if config.recording_enabled:
        await setup_room_recording(room.name, session_id)
    
    return room

async def setup_room_recording(room_name: str, session_id: str):
    """Configure composite recording for the meeting."""
    
    egress_options = RoomCompositeEgressOptions(
        room_name=room_name,
        layout="grid",  # Grid layout showing all participants
        
        # Audio output
        audio_only=False,
        
        # File output
        file_outputs=[
            EncodedFileOutput(
                file_type=EncodedFileType.MP4,
                filepath=f"s3://sawt-recordings/{session_id}/composite.mp4"
            )
        ],
        
        # Per-track outputs for individual agent recordings
        track_outputs=[
            TrackEgressOptions(
                track_source=TrackSource.MICROPHONE,
                filepath=f"s3://sawt-recordings/{session_id}/tracks/{{publisher_identity}}.ogg"
            )
        ]
    )
    
    await livekit_client.start_egress(egress_options)
```

### 8.2 Participant Management

```mermaid
sequenceDiagram
    participant MO as Meeting Orchestrator
    participant LKM as LiveKit Manager
    participant LK as LiveKit Cloud
    participant User as User Client
    participant Agents as Agent Participants
    
    MO->>LKM: Create Room
    LKM->>LK: Create Room Request
    LK-->>LKM: Room Created
    LKM-->>MO: Room Info
    
    par User Join
        MO->>LKM: Generate User Token
        LKM->>LK: Create Token
        LK-->>LKM: Token
        LKM-->>User: Connection Token
        User->>LK: Join Room
        LK-->>LKM: User Joined Event
    and Agents Join
        loop For Each Agent
            MO->>LKM: Generate Agent Token
            LKM->>LK: Create Token
            LK-->>LKM: Token
            LKM-->>Agents: Connection Token
            Agents->>LK: Join Room
            LK-->>LKM: Agent Joined Event
        end
    end
    
    LKM->>MO: All Participants Connected
    MO->>MO: Start Meeting Session
```

### 8.3 Track Management

```python
class LiveKitTrackManager:
    """Manages audio tracks for multi-agent meeting."""
    
    def __init__(self, room: Room):
        self.room = room
        self.audio_tracks: Dict[str, AudioTrack] = {}
        self.subscriptions: Dict[str, List[str]] = {}  # participant -> subscribed tracks
    
    async def publish_agent_audio(
        self,
        agent_id: str,
        audio_data: bytes,
        sample_rate: int = 48000
    ):
        """Publish agent TTS audio to LiveKit room."""
        
        # Create or get audio track for agent
        if agent_id not in self.audio_tracks:
            track = LocalAudioTrack.create_audio_track(
                f"audio-{agent_id}",
                AudioSource(sample_rate, 1)  # Mono
            )
            await self.room.local_participant.publish_track(track)
            self.audio_tracks[agent_id] = track
        
        # Publish audio frame
        track = self.audio_tracks[agent_id]
        frame = AudioFrame(
            data=audio_data,
            sample_rate=sample_rate,
            channels=1,
            samples_per_channel=len(audio_data) // 2
        )
        await track.source.capture_frame(frame)
    
    async def subscribe_to_user_audio(self, user_participant_id: str):
        """Subscribe to user's audio for STT processing."""
        
        participant = self.room.participants.get(user_participant_id)
        if not participant:
            raise ValueError(f"Participant {user_participant_id} not found")
        
        # Subscribe to audio tracks
        for track_sid, track in participant.tracks.items():
            if track.kind == TrackKind.KIND_AUDIO:
                await participant.subscribe_to_track(track_sid)
                
                # Set up audio stream handler
                audio_stream = AudioStream(track)
                asyncio.create_task(
                    self._process_user_audio_stream(audio_stream)
                )
    
    async def _process_user_audio_stream(self, stream: AudioStream):
        """Process incoming user audio for transcription."""
        async for frame in stream:
            # Send to STT service
            await stt_service.process_audio_frame(frame)
```

### 8.4 Room Events Handling

```python
class RoomEventHandler:
    """Handle LiveKit room events for meeting orchestration."""
    
    def __init__(self, orchestrator: MeetingOrchestrator):
        self.orchestrator = orchestrator
        self.room: Optional[Room] = None
    
    async def on_room_event(self, event: RoomEvent):
        """Dispatch room events to appropriate handlers."""
        
        handlers = {
            RoomEventType.PARTICIPANT_CONNECTED: self._on_participant_connected,
            RoomEventType.PARTICIPANT_DISCONNECTED: self._on_participant_disconnected,
            RoomEventType.TRACK_PUBLISHED: self._on_track_published,
            RoomEventType.TRACK_UNPUBLISHED: self._on_track_unpublished,
            RoomEventType.TRACK_SUBSCRIBED: self._on_track_subscribed,
            RoomEventType.DATA_RECEIVED: self._on_data_received,
            RoomEventType.CONNECTION_QUALITY_CHANGED: self._on_quality_changed,
            RoomEventType.DISCONNECTED: self._on_disconnected,
        }
        
        handler = handlers.get(event.type)
        if handler:
            await handler(event)
    
    async def _on_participant_connected(self, event: RoomEvent):
        """Handle new participant joining."""
        participant = event.participant
        
        # Identify if user or agent
        metadata = json.loads(participant.metadata or '{}')
        participant_type = metadata.get('type', 'unknown')
        
        if participant_type == 'user':
            await self.orchestrator.on_user_joined(participant.identity)
        elif participant_type == 'agent':
            agent_id = metadata.get('agent_id')
            await self.orchestrator.on_agent_joined(agent_id, participant.identity)
    
    async def _on_track_subscribed(self, event: RoomEvent):
        """Handle audio track subscription."""
        track = event.track
        participant = event.participant
        
        if track.kind == TrackKind.KIND_AUDIO:
            # Set up audio processing pipeline
            if participant.identity == self.orchestrator.user_id:
                # User audio -> STT
                await self._setup_user_audio_pipeline(track)
            else:
                # Agent audio -> Transcription only
                await self._setup_agent_audio_pipeline(track)
    
    async def _on_data_received(self, event: RoomEvent):
        """Handle data messages (user commands, reactions)."""
        data = json.loads(event.data.decode('utf-8'))
        
        message_type = data.get('type')
        
        if message_type == 'user_command':
            await self.orchestrator.handle_user_command(data)
        elif message_type == 'interrupt':
            await self.orchestrator.handle_user_interrupt()
        elif message_type == 'reaction':
            await self.orchestrator.handle_user_reaction(data)
        elif message_type == 'text_input':
            await self.orchestrator.handle_text_input(data)
```

---

## 9. Meeting Features

### 9.1 Live Transcript

```mermaid
flowchart TB
    subgraph Sources["Audio Sources"]
        User["User Audio"]
        Agent1["Agent 1 Audio"]
        Agent2["Agent 2 Audio"]
        AgentN["Agent N Audio"]
    end
    
    subgraph Processing["Transcript Processing"]
        STT["STT Engine\n(Streaming)"]
        SpeakerID["Speaker\nIdentification"]
        Timestamp["Timestamp\nAssignment"]
        Segment["Segment\nBuffering"]
    end
    
    subgraph Storage["Transcript Storage"]
        Live["Live Buffer\n(Redis)"]
        Persistent["Persistent Store\n(PostgreSQL)"]
        Export["Export Formats\n(JSON, TXT, PDF)"]
    end
    
    subgraph Display["Client Display"]
        Realtime["Real-time\nStreaming"]
        UI["Transcript UI\n(Speaker Labels)"]
        Search["Search &\nHighlight"]
    end
    
    User & Agent1 & Agent2 & AgentN --> STT
    STT --> SpeakerID --> Timestamp --> Segment
    Segment --> Live
    Segment --> Persistent
    Live --> Realtime --> UI
    Persistent --> Export
    UI --> Search
```

### 9.2 Topic Tracking

```python
class TopicTracker:
    """Track and extract discussion topics in real-time."""
    
    def __init__(self, llm_client: LLMClient):
        self.llm = llm_client
        self.current_topic: Optional[str] = None
        self.topic_history: List[TopicTransition] = []
        self.topic_buffer: List[str] = []
    
    async def process_utterance(self, utterance: TranscriptEntry):
        """Process new utterance for topic changes."""
        self.topic_buffer.append(utterance.text)
        
        # Keep last 5 utterances for context
        if len(self.topic_buffer) > 5:
            self.topic_buffer.pop(0)
        
        # Check for topic change every 3 utterances
        if len(self.topic_buffer) >= 3:
            await self._detect_topic_change()
    
    async def _detect_topic_change(self):
        """Use LLM to detect if topic has changed."""
        
        prompt = f"""
Current topic: {self.current_topic or "None yet"}

Recent conversation:
{chr(10).join(f"- {u}" for u in self.topic_buffer)}

Has the topic changed? If yes, what is the new topic?
Respond in JSON:
{{
    "topic_changed": true/false,
    "new_topic": "brief topic name (3-5 words)" or null,
    "confidence": 0.0-1.0
}}
"""
        
        response = await self.llm.complete(prompt)
        result = json.loads(response)
        
        if result["topic_changed"] and result["confidence"] > 0.7:
            old_topic = self.current_topic
            self.current_topic = result["new_topic"]
            
            # Record transition
            transition = TopicTransition(
                from_topic=old_topic,
                to_topic=self.current_topic,
                timestamp=datetime.utcnow(),
                confidence=result["confidence"]
            )
            self.topic_history.append(transition)
            
            # Notify orchestrator
            await self._notify_topic_change(transition)
    
    def get_topic_visualization(self) -> Dict:
        """Generate topic flow data for UI visualization."""
        return {
            "current_topic": self.current_topic,
            "topic_history": [
                {
                    "topic": t.to_topic,
                    "started_at": t.timestamp.isoformat(),
                    "duration_seconds": self._get_topic_duration(t)
                }
                for t in self.topic_history
            ],
            "topic_distribution": self._calculate_topic_distribution()
        }
```

### 9.3 Agent Speaking Indicators

```mermaid
flowchart LR
    subgraph States["Agent States"]
        Idle["Idle\n(Gray)"]
        Thinking["Thinking\n(Yellow Pulse)"]
        Speaking["Speaking\n(Green + Waveform)"]
        Interrupted["Interrupted\n(Red Flash)"]
        Waiting["Waiting\n(Blue)"]
    end
    
    subgraph Triggers["State Triggers"]
        T1["Turn Granted"]
        T2["LLM Processing"]
        T3["TTS Generation"]
        T4["Audio Playing"]
        T5["Interrupt"]
        T6["Turn Complete"]
    end
    
    Idle -->|T1| Thinking
    Thinking -->|T2| Speaking
    Speaking -->|T5| Interrupted
    Speaking -->|T6| Idle
    Interrupted -->|Resume| Speaking
    Idle -->|T3| Waiting
    Waiting -->|T4| Speaking
```

### 9.4 User Controls

```python
class UserControlHandler:
    """Handle user control commands during meeting."""
    
    async def handle_control(self, command: UserCommand):
        """Dispatch user control commands."""
        
        handlers = {
            "mute_self": self._handle_mute,
            "unmute_self": self._handle_unmute,
            "push_to_talk": self._handle_push_to_talk,
            "text_input": self._handle_text_input,
            "call_agent": self._handle_call_agent,
            "change_topic": self._handle_change_topic,
            "pause_meeting": self._handle_pause,
            "resume_meeting": self._handle_resume,
            "end_meeting": self._handle_end,
            "reaction": self._handle_reaction,
            "request_summary": self._handle_summary_request,
        }
        
        handler = handlers.get(command.type)
        if handler:
            await handler(command)
    
    async def _handle_call_agent(self, command: UserCommand):
        """User explicitly calls on specific agent."""
        agent_id = command.payload.get("agent_id")
        question = command.payload.get("question", "")
        
        # Interrupt current speaker if any
        if self.orchestrator.current_speaker:
            await self.orchestrator.handle_user_interrupt()
        
        # Grant turn to called agent with context
        await self.orchestrator.grant_turn_to_agent(
            agent_id=agent_id,
            context={
                "called_by_user": True,
                "user_question": question,
                "directed": True
            }
        )
    
    async def _handle_change_topic(self, command: UserCommand):
        """User explicitly changes discussion topic."""
        new_topic = command.payload.get("topic")
        
        # Update topic tracker
        await self.topic_tracker.force_topic_change(new_topic)
        
        # Notify all agents
        await self.orchestrator.broadcast_system_message(
            f"Topic changed to: {new_topic}"
        )
        
        # In moderated mode, have moderator acknowledge
        if self.config.moderator.enabled:
            moderator_id = self.config.agents[self.config.moderator.agent_index].agent_id
            await self.orchestrator.grant_turn_to_agent(
                agent_id=moderator_id,
                context={"topic_transition": True, "new_topic": new_topic}
            )
```

### 9.5 Agent Reactions

```python
class AgentReactionSystem:
    """System for agents to show non-verbal reactions."""
    
    REACTION_TYPES = {
        "agree": {"emoji": "👍", "color": "#4CAF50"},
        "disagree": {"emoji": "👎", "color": "#F44336"},
        "interesting": {"emoji": "💡", "color": "#FFC107"},
        "confused": {"emoji": "❓", "color": "#9E9E9E"},
        "emphasis": {"emoji": "❗", "color": "#FF5722"},
        "thinking": {"emoji": "🤔", "color": "#2196F3"},
    }
    
    async def evaluate_for_reaction(
        self,
        agent_id: str,
        transcript_entry: TranscriptEntry
    ) -> Optional[AgentReaction]:
        """Determine if agent should show a reaction to an utterance."""
        
        agent = self.agents[agent_id]
        
        # Skip if agent is currently speaking
        if self.orchestrator.current_speaker == agent_id:
            return None
        
        prompt = f"""
You are {agent.name}, {agent.persona}.

Another participant just said: "{transcript_entry.text}"

Should you show a non-verbal reaction? Consider:
- Do you strongly agree or disagree?
- Is this an interesting or surprising point?
- Would a reaction add value without interrupting?

Respond with reaction type or "none":
Options: agree, disagree, interesting, confused, emphasis, thinking, none
"""
        
        response = await self.llm.complete(prompt)
        reaction_type = response.strip().lower()
        
        if reaction_type in self.REACTION_TYPES:
            return AgentReaction(
                agent_id=agent_id,
                reaction_type=reaction_type,
                timestamp=datetime.utcnow(),
                target_utterance_id=transcript_entry.id
            )
        
        return None
```

---

## 10. Post-Meeting Outputs

### 10.1 Output Generation Pipeline

```mermaid
flowchart TB
    subgraph Inputs["Meeting Data"]
        Transcript["Full Transcript"]
        Recording["Audio Recording"]
        Metadata["Session Metadata"]
        Topics["Topic History"]
    end
    
    subgraph Processing["Post-Processing"]
        Summary["Summary Engine"]
        Actions["Action Item\nExtractor"]
        Analytics["Analytics\nGenerator"]
        Export["Export\nGenerator"]
    end
    
    subgraph Outputs["Deliverables"]
        SummaryDoc["Meeting Summary\n(Markdown)"]
        ActionList["Action Items\n(JSON)"]
        AnalyticsDoc["Analytics Report\n(Charts + Data)"]
        TranscriptFiles["Transcript\n(JSON, TXT, PDF)"]
        AudioFiles["Audio Files\n(MP3, OGG)"]
    end
    
    Transcript --> Summary --> SummaryDoc
    Transcript --> Actions --> ActionList
    Transcript & Metadata & Topics --> Analytics --> AnalyticsDoc
    Transcript --> Export --> TranscriptFiles
    Recording --> Export --> AudioFiles
```

### 10.2 Summary Generation

```python
class SummaryEngine:
    """Generate comprehensive meeting summaries."""
    
    async def generate_summary(
        self,
        session_id: str,
        transcript: List[TranscriptEntry],
        config: MeetingConfig
    ) -> MeetingSummary:
        """Generate structured meeting summary."""
        
        # Build summary prompt
        transcript_text = self._format_transcript_for_llm(transcript)
        
        prompt = f"""
Analyze this multi-agent meeting transcript and generate a structured summary.

Meeting: {config.name}
Agents: {', '.join(a.name for a in config.agents)}

TRANSCRIPT:
{transcript_text}

Generate a JSON response with:
1. Executive summary (2-3 sentences)
2. Key discussion points (bullet points)
3. Decisions made
4. Areas of agreement
5. Areas of disagreement or open questions
6. Topics covered and time spent on each
7. Notable quotes or insights from each agent

Response format:
{{
    "executive_summary": "...",
    "key_points": ["...", "..."],
    "decisions": ["...", "..."],
    "agreements": ["...", "..."],
    "disagreements": ["...", "..."],
    "topics": [{{"topic": "...", "duration_minutes": N}}],
    "agent_insights": {{
        "agent_name": ["insight 1", "insight 2"]
    }}
}}
"""
        
        response = await self.llm.complete(prompt, model="gpt-4o")
        summary_data = json.loads(response)
        
        return MeetingSummary(
            session_id=session_id,
            generated_at=datetime.utcnow(),
            **summary_data
        )
    
    async def extract_action_items(
        self,
        transcript: List[TranscriptEntry]
    ) -> List[ActionItem]:
        """Extract action items from meeting transcript."""
        
        prompt = f"""
Extract all action items, tasks, and follow-ups from this meeting transcript.

For each action item, identify:
- Task description
- Who it's assigned to (if mentioned)
- Deadline (if mentioned)
- Priority (high/medium/low)
- Related context

Transcript:
{self._format_transcript_for_llm(transcript)}

Response format:
{{
    "action_items": [
        {{
            "description": "...",
            "assignee": "..." or null,
            "deadline": "..." or null,
            "priority": "high/medium/low",
            "context": "..."
        }}
    ]
}}
"""
        
        response = await self.llm.complete(prompt)
        data = json.loads(response)
        
        return [ActionItem(**item) for item in data["action_items"]]
```

### 10.3 Analytics Generation

```python
class MeetingAnalytics:
    """Generate meeting analytics and insights."""
    
    def generate_analytics(
        self,
        transcript: List[TranscriptEntry],
        config: MeetingConfig
    ) -> AnalyticsReport:
        """Compute comprehensive meeting analytics."""
        
        # Speaking time per participant
        speaking_time = self._calculate_speaking_time(transcript)
        
        # Topic distribution
        topic_distribution = self._calculate_topic_distribution(transcript)
        
        # Sentiment analysis
        sentiment = self._analyze_sentiment(transcript)
        
        # Interaction patterns
        interactions = self._analyze_interactions(transcript)
        
        # Engagement metrics
        engagement = self._calculate_engagement(transcript, config.agents)
        
        return AnalyticsReport(
            total_duration_minutes=self._get_duration(transcript),
            speaking_time_distribution=speaking_time,
            topic_distribution=topic_distribution,
            sentiment_over_time=sentiment,
            interaction_matrix=interactions,
            engagement_scores=engagement,
            word_count_per_agent=self._count_words(transcript),
            interruption_count=self._count_interruptions(transcript),
            silence_periods=self._detect_silences(transcript)
        )
    
    def _analyze_interactions(self, transcript: List[TranscriptEntry]) -> Dict:
        """Analyze who responds to whom (interaction matrix)."""
        
        interactions = defaultdict(lambda: defaultdict(int))
        
        for i in range(1, len(transcript)):
            prev_speaker = transcript[i-1].speaker_id
            curr_speaker = transcript[i].speaker_id
            
            if prev_speaker != curr_speaker:
                interactions[prev_speaker][curr_speaker] += 1
        
        return dict(interactions)
```

### 10.4 Output Formats

| Output Type | Format | Description |
|-------------|--------|-------------|
| **Full Transcript** | JSON | Structured with metadata, timestamps, speaker IDs |
| **Full Transcript** | TXT | Human-readable plain text |
| **Full Transcript** | PDF | Formatted document with speaker colors |
| **Summary** | Markdown | Executive summary with sections |
| **Action Items** | JSON | Structured tasks with assignees |
| **Action Items** | CSV | Spreadsheet-compatible format |
| **Audio** | MP4 | Composite recording (all participants) |
| **Audio** | MP3 | Individual agent tracks |
| **Analytics** | JSON | Raw analytics data |
| **Analytics** | HTML | Visual report with charts |

---

## 11. API Endpoints

### 11.1 Meeting Room Management

```yaml
# Meeting Rooms

POST /v1/meeting-rooms
  Description: Create a new meeting room configuration
  Request Body: MeetingRoomConfiguration (without room_id)
  Response: 201 Created + MeetingRoomConfiguration with room_id
  
GET /v1/meeting-rooms
  Description: List user's meeting rooms
  Query Parameters:
    - status: active, archived (optional)
    - limit: integer (default 20)
    - offset: integer (default 0)
  Response: 200 OK + { rooms: [...], total: N }

GET /v1/meeting-rooms/{room_id}
  Description: Get meeting room configuration
  Response: 200 OK + MeetingRoomConfiguration
  
PATCH /v1/meeting-rooms/{room_id}
  Description: Update meeting room configuration
  Request Body: Partial MeetingRoomConfiguration
  Response: 200 OK + Updated MeetingRoomConfiguration
  
DELETE /v1/meeting-rooms/{room_id}
  Description: Delete meeting room (must be inactive)
  Response: 204 No Content

# Room Templates

POST /v1/meeting-rooms/{room_id}/duplicate
  Description: Duplicate room configuration
  Response: 201 Created + New MeetingRoomConfiguration

GET /v1/meeting-rooms/templates
  Description: Get preset room templates
  Response: 200 OK + List of template configurations
```

### 11.2 Agent Management

```yaml
# Agent Configuration

POST /v1/meeting-rooms/{room_id}/agents
  Description: Add agent to meeting room
  Request Body: AgentConfiguration (without agent_id)
  Response: 201 Created + AgentConfiguration with agent_id
  
GET /v1/meeting-rooms/{room_id}/agents
  Description: List agents in room
  Response: 200 OK + { agents: [...] }

GET /v1/meeting-rooms/{room_id}/agents/{agent_id}
  Description: Get agent configuration
  Response: 200 OK + AgentConfiguration

PATCH /v1/meeting-rooms/{room_id}/agents/{agent_id}
  Description: Update agent configuration
  Request Body: Partial AgentConfiguration
  Response: 200 OK + Updated AgentConfiguration

DELETE /v1/meeting-rooms/{room_id}/agents/{agent_id}
  Description: Remove agent from room
  Response: 204 No Content

POST /v1/meeting-rooms/{room_id}/agents/reorder
  Description: Reorder agents (affects round-robin)
  Request Body: { agent_ids: [ordered list] }
  Response: 200 OK
```

### 11.3 Session Management

```yaml
# Session Lifecycle

POST /v1/meeting-rooms/{room_id}/sessions/start
  Description: Start a new meeting session
  Request Body:
    - scheduled_duration_minutes: integer (optional)
    - start_immediately: boolean (default true)
  Response: 201 Created + Session object
    {
      session_id: "sess_xxx",
      status: "starting",
      room_id: "mr_xxx",
      started_at: "2025-03-12T10:00:00Z",
      estimated_ready_at: "2025-03-12T10:00:15Z"
    }

POST /v1/meeting-rooms/{room_id}/sessions/{session_id}/pause
  Description: Pause active meeting
  Response: 200 OK + Session (status: paused)

POST /v1/meeting-rooms/{room_id}/sessions/{session_id}/resume
  Description: Resume paused meeting
  Response: 200 OK + Session (status: active)

POST /v1/meeting-rooms/{room_id}/sessions/{session_id}/end
  Description: End meeting session
  Request Body:
    - reason: user_ended | timeout | error (optional)
  Response: 200 OK + Session (status: ending)

GET /v1/meeting-rooms/{room_id}/sessions/{session_id}
  Description: Get session status
  Response: 200 OK + Session object

GET /v1/meeting-rooms/{room_id}/sessions/{session_id}/status
  Description: Get real-time session status (lightweight)
  Response: 200 OK + { status, current_speaker, duration_seconds }
```

### 11.4 Join & Connection

```yaml
# Connection

GET /v1/meeting-rooms/{room_id}/sessions/{session_id}/join
  Description: Get LiveKit connection token for user
  Response: 200 OK +
    {
      server_url: "wss://sawt.livekit.cloud",
      token: "eyJ...",
      room_name: "sawt-meeting-sess_xxx",
      expires_at: "2025-03-12T11:00:00Z"
    }

POST /v1/meeting-rooms/{room_id}/sessions/{session_id}/invite
  Description: Generate invite link for guest
  Request Body:
    - guest_email: string
    - permissions: ["speak", "listen"] (default both)
    - expires_in_hours: integer (default 24)
  Response: 201 Created + { invite_url, expires_at }
```

### 11.5 Real-Time Controls

```yaml
# User Controls

POST /v1/meeting-rooms/{room_id}/sessions/{session_id}/speak
  Description: Send text input (when user prefers typing)
  Request Body:
    - text: string
    - interrupt: boolean (default false)
  Response: 202 Accepted

POST /v1/meeting-rooms/{room_id}/sessions/{session_id}/direct/{agent_id}
  Description: Directly call on specific agent
  Request Body:
    - question: string (optional)
    - context: string (optional)
  Response: 202 Accepted

POST /v1/meeting-rooms/{room_id}/sessions/{session_id}/topic
  Description: Change discussion topic
  Request Body:
    - topic: string
    - notify_agents: boolean (default true)
  Response: 202 Accepted

POST /v1/meeting-rooms/{room_id}/sessions/{session_id}/interrupt
  Description: Interrupt current speaker
  Response: 202 Accepted

POST /v1/meeting-rooms/{room_id}/sessions/{session_id}/react
  Description: Send reaction
  Request Body:
    - reaction: agree | disagree | interesting | confused
  Response: 202 Accepted

POST /v1/meeting-rooms/{room_id}/sessions/{session_id}/mode
  Description: Change discussion mode
  Request Body:
    - mode: moderated | round_robin | free_form | user_directed
  Response: 202 Accepted

# WebSocket Events (via LiveKit data channel)

# Client -> Server Commands:
# - { type: "mute_self" }
# - { type: "unmute_self" }
# - { type: "request_summary" }
# - { type: "request_action_items" }

# Server -> Client Events:
# - { type: "turn_changed", agent_id, agent_name }
# - { type: "topic_changed", topic, previous_topic }
# - { type: "agent_reaction", agent_id, reaction_type }
# - { type: "transcript_update", entry }
# - { type: "meeting_ending", reason, time_remaining }
```

### 11.6 Results & Outputs

```yaml
# Transcript

GET /v1/meeting-rooms/{room_id}/sessions/{session_id}/transcript
  Description: Get full meeting transcript
  Query Parameters:
    - format: json | txt | srt (default json)
    - speaker: agent_id (optional, filter by speaker)
    - start_time: ISO timestamp (optional)
    - end_time: ISO timestamp (optional)
  Response: 200 OK + Transcript in requested format

GET /v1/meeting-rooms/{room_id}/sessions/{session_id}/transcript/stream
  Description: WebSocket stream for real-time transcript
  Protocol: WebSocket

# Summary

GET /v1/meeting-rooms/{room_id}/sessions/{session_id}/summary
  Description: Get AI-generated meeting summary
  Query Parameters:
    - format: json | markdown (default json)
  Response: 200 OK + MeetingSummary
  
  # While meeting is active, returns partial/live summary
  # After completion, returns final summary

# Action Items

GET /v1/meeting-rooms/{room_id}/sessions/{session_id}/actions
  Description: Get extracted action items
  Query Parameters:
    - format: json | csv (default json)
    - status: all | pending | completed (default all)
  Response: 200 OK + ActionItem[]

PATCH /v1/meeting-rooms/{room_id}/sessions/{session_id}/actions/{action_id}
  Description: Update action item status
  Request Body:
    - status: pending | in_progress | completed | cancelled
    - assignee: string (optional)
    - notes: string (optional)
  Response: 200 OK

# Recording

GET /v1/meeting-rooms/{room_id}/sessions/{session_id}/recording
  Description: Get recording information
  Response: 200 OK +
    {
      status: "processing" | "ready",
      composite_url: "...",
      individual_tracks: [...],
      expires_at: "..."
    }

GET /v1/meeting-rooms/{room_id}/sessions/{session_id}/recording/download
  Description: Get download URL for recording
  Query Parameters:
    - track: "composite" | agent_id (default composite)
    - format: mp4 | mp3 | ogg
  Response: 302 Redirect to signed URL

# Analytics

GET /v1/meeting-rooms/{room_id}/sessions/{session_id}/analytics
  Description: Get meeting analytics
  Query Parameters:
    - format: json | html (default json)
  Response: 200 OK + AnalyticsReport

GET /v1/meeting-rooms/{room_id}/analytics
  Description: Get aggregated analytics across sessions
  Query Parameters:
    - from_date: ISO date
    - to_date: ISO date
  Response: 200 OK + AggregatedAnalytics
```

---

## 12. Use Case Flows

### 12.1 Business Advisory Board: Q3 Strategy Review

```mermaid
sequenceDiagram
    autonumber
    participant CEO as CEO (User)
    participant CFO as CFO Agent
    participant Legal as Legal Agent
    participant Marketing as CMO Agent
    participant Ops as COO Agent
    participant MO as Orchestrator
    
    Note over CEO,MO: Meeting: Q3 Strategy Review
    
    CEO->>MO: "Start Meeting"
    MO->>CFO: Initialize
    MO->>Legal: Initialize
    MO->>Marketing: Initialize
    MO->>Ops: Initialize
    
    CFO-->>MO: Ready
    Legal-->>MO: Ready
    Marketing-->>MO: Ready
    Ops-->>MO: Ready
    
    MO->>CFO: Grant Turn (Moderator)
    CFO->>CEO: "Welcome to Q3 strategy review. Let's start with revenue projections."
    
    MO->>CFO: "What's our Q3 revenue forecast?"
    CFO->>CEO: "Based on current pipeline, we're projecting 15% growth..."
    CFO->>MO: Complete
    
    MO->>Marketing: Grant Turn
    Marketing->>CEO: "That aligns with our campaign performance. However..."
    Marketing->>Legal: "...we need to ensure compliance with new ad regulations."
    Marketing->>MO: Complete
    
    MO->>Legal: Grant Turn
    Legal->>CEO: "Yes, the new Saudi PDPL requirements affect our targeting..."
    Legal->>Marketing: "We should review the consent mechanisms."
    Legal->>MO: Complete
    
    CEO->>MO: "What about operational capacity?"
    MO->>Ops: Grant Turn (User Directed)
    
    Ops->>CEO: "We can support 15% growth, but 20% would strain logistics..."
    Ops->>CFO: "...which impacts the margin projections."
    Ops->>MO: Complete
    
    CFO->>MO: Request Floor (High Relevance)
    MO->>CFO: Grant Turn
    CFO->>CEO: "Exactly. At 20% growth, margins compress by 3 points..."
    
    Note over CEO,MO: Discussion continues with synthesis...
```

### 12.2 Medical Second Opinion: Multi-Specialist Consultation

```mermaid
sequenceDiagram
    autonumber
    participant Patient as Patient/Doctor (User)
    participant Cardio as Cardiologist Agent
    participant Neuro as Neurologist Agent
    participant GP as General Practitioner Agent
    participant MO as Orchestrator
    
    Note over Patient,MO: Case: Chest pain with neurological symptoms
    
    Patient->>MO: Present case + upload records
    MO->>Cardio: Initialize + load ECG, echo data
    MO->>Neuro: Initialize + load MRI, neuro exam
    MO->>GP: Initialize + load full history
    
    MO->>GP: Grant Turn
    GP->>Patient: "Let me summarize the presenting symptoms..."
    GP->>MO: Complete
    
    MO->>Cardio: Grant Turn
    Cardio->>Patient: "The ECG shows non-specific ST changes..."
    Cardio->>Neuro: "But the concomitant dizziness concerns me."
    Cardio->>MO: Complete
    
    MO->>Neuro: Grant Turn
    Neuro->>Patient: "The MRI is negative for acute stroke..."
    Neuro->>Cardio: "...but could this be cardiac embolization?"
    Neuro->>MO: Complete
    
    Cardio->>MO: Request Floor
    MO->>Cardio: Grant Turn
    Cardio->>Neuro: "Possible. The atrial fibrillation on Holter..."
    Cardio->>Patient: "...suggests we need anticoagulation workup."
    
    GP->>MO: "What about the patient's diabetes?"
    MO->>GP: Grant Turn (User Directed)
    
    GP->>Cardio: "Does this change our approach given HbA1c of 9?"
    GP->>Patient: "We need tighter glucose control before any procedure."
    
    Note over Patient,MO: Consensus reached on treatment plan
```

### 12.3 Educational Tutoring: Multi-Subject Support

```mermaid
sequenceDiagram
    autonumber
    participant Student as Student (User)
    participant Math as Math Tutor Agent
    participant Physics as Physics Tutor Agent
    participant Coach as Study Coach Agent
    participant MO as Orchestrator
    
    Note over Student,MO: Topic: Projectile Motion (Math + Physics)
    
    Student->>MO: "I don't understand projectile motion"
    
    MO->>Physics: Grant Turn (Highest Relevance)
    Physics->>Student: "Projectile motion combines horizontal and vertical..."
    Physics->>MO: Complete
    
    Student->>MO: "But how do I calculate the maximum height?"
    
    MO->>Math: Grant Turn
    Math->>Student: "We use the kinematic equation: v² = u² + 2as..."
    Math->>Physics: "Can you explain what each variable means physically?"
    Math->>MO: Complete
    
    MO->>Physics: Grant Turn
    Physics->>Student: "v is final velocity, zero at max height..."
    Physics->>Math: "...and u is initial vertical velocity."
    Physics->>MO: Complete
    
    Student->>MO: "I get confused which formula to use when"
    
    MO->>Coach: Grant Turn
    Coach->>Student: "Let's create a decision tree for formula selection..."
    Coach->>Math: "Can you list the key kinematic equations?"
    Coach->>Physics: "And when do we apply each?"
    
    par Parallel Teaching
        Math->>Student: "Equation 1: v = u + at..."
        Physics->>Student: "Use this when time is involved..."
    end
    
    Note over Student,MO: Student practices with guided examples
```

### 12.4 Content Generation: Podcast Episode Creation

```mermaid
sequenceDiagram
    autonumber
    participant Producer as Producer (User)
    participant Host as Host Agent
    participant Expert1 as Domain Expert 1
    participant Expert2 as Domain Expert 2
    participant MO as Orchestrator
    
    Note over Producer,MO: Episode: "The Future of AI in Healthcare"
    
    Producer->>MO: Start with intro outline
    
    MO->>Host: Grant Turn
    Host->>Producer: "Welcome to Tech Forward. Today we're exploring..."
    Host->>Expert1: "Dr. Sarah, you've been implementing AI in radiology..."
    Host->>MO: Complete
    
    MO->>Expert1: Grant Turn
    Expert1->>Producer: "Yes, AI has transformed how we detect anomalies..."
    Expert1->>Expert2: "But I'd love to hear about the regulatory challenges."
    Expert1->>MO: Complete
    
    MO->>Expert2: Grant Turn
    Expert2->>Producer: "The FDA approval process is still catching up..."
    Expert2->>Expert1: "How do you handle liability when AI misses something?"
    Expert2->>MO: Complete
    
    Expert1->>MO: Request Floor
    MO->>Expert1: Grant Turn
    Expert1->>Expert2: "That's the key question. We maintain human oversight..."
    Expert1->>Producer: "...but the liability framework is still evolving."
    
    Producer->>MO: "Transition to patient outcomes"
    MO->>Host: Grant Turn (User Directed)
    
    Host->>Expert1: "Let's talk about patient outcomes. What improvements..."
    Host->>Expert2: "...have you seen in your practice?"
    
    par Expert Discussion
        Expert1->>Producer: "Detection rates improved 40%..."
        Expert2->>Producer: "And false positives dropped significantly..."
    end
    
    MO->>Host: Grant Turn
    Host->>Producer: "That's all for today. Thanks to our guests..."
    
    Note over Producer,MO: Episode complete, export audio
```

---

## 13. Scaling Considerations

### 13.1 Resource Allocation Model

```mermaid
flowchart TB
    subgraph Meeting["Single Meeting Resources"]
        subgraph Audio["Audio Processing"]
            STT["STT: 1 instance\n~2GB RAM, 1 GPU"]
            TTS["TTS: N instances\n~1GB RAM each, GPU shared"]
        end
        
        subgraph AI["AI Processing"]
            LLM["LLM: N parallel\n~500MB context each"]
            Context["Context Management\n~100MB per agent"]
        end
        
        subgraph Orchestration["Orchestration"]
            MO["Meeting Orchestrator\n~200MB RAM"]
            State["State Management\nRedis connection"]
        end
    end
    
    subgraph Scaling["Scaling Factors"]
        Agents["N Agents:\n2-6 recommended\nMax 8"]
        Duration["Duration:\n5-240 minutes"]
        Concurrent["Concurrent Meetings:\nTier-dependent"]
    end
    
    Agents --> STT
    Agents --> TTS
    Agents --> LLM
    Agents --> Context
```

### 13.2 Resource Requirements per Meeting

| Component | Base | Per Agent | Total for 4 Agents |
|-----------|------|-----------|-------------------|
| **STT** | 2GB RAM, 0.5 GPU | - | 2GB RAM, 0.5 GPU |
| **TTS** | - | 1GB RAM | 4GB RAM, 1 GPU |
| **LLM** | - | 500MB RAM | 2GB RAM |
| **Context** | - | 100MB RAM | 400MB RAM |
| **Orchestrator** | 200MB RAM | - | 200MB RAM |
| **LiveKit** | 100MB RAM | 50MB | 300MB RAM |
| **Total** | - | - | **~9GB RAM, 1.5 GPU** |

### 13.3 Scaling Limits

```yaml
Per Meeting Limits:
  max_agents: 8
  recommended_agents: 2-6
  max_duration_minutes: 240
  recommended_duration_minutes: 30-90
  
Per User Limits (by Tier):
  free:
    concurrent_meetings: 0  # No multi-agent on free tier
    max_agents_per_meeting: 0
    
  starter:
    concurrent_meetings: 1
    max_agents_per_meeting: 3
    max_meeting_duration: 30
    
  professional:
    concurrent_meetings: 2
    max_agents_per_meeting: 5
    max_meeting_duration: 120
    
  enterprise:
    concurrent_meetings: 5
    max_agents_per_meeting: 8
    max_meeting_duration: 240
    
System Limits:
  max_concurrent_meetings_per_node: 10
  gpu_pool_size: Dynamic scaling
  pre_warmed_agents: 20  # Ready to start immediately
```

### 13.4 Resource Pooling & Pre-warming

```python
class AgentPoolManager:
    """Manage agent instance pooling for fast meeting startup."""
    
    def __init__(self):
        self.warm_pools: Dict[str, Queue] = {}  # config_hash -> queue
        self.active_agents: Dict[str, AgentInstance] = {}
        self.max_pool_size = 20
        
    async def prewarm_agent(self, config: AgentConfiguration):
        """Pre-warm an agent instance for fast startup."""
        
        config_hash = self._hash_config(config)
        
        if config_hash not in self.warm_pools:
            self.warm_pools[config_hash] = Queue()
        
        pool = self.warm_pools[config_hash]
        
        if pool.qsize() < self.max_pool_size:
            # Initialize agent with LLM connection
            instance = await self._create_agent_instance(config)
            await instance.warm()  # Load model, establish connections
            await pool.put(instance)
    
    async def acquire_agent(
        self,
        config: AgentConfiguration,
        session_id: str
    ) -> AgentInstance:
        """Acquire agent instance for a meeting."""
        
        config_hash = self._hash_config(config)
        pool = self.warm_pools.get(config_hash)
        
        # Try to get from warm pool
        if pool and not pool.empty():
            instance = await pool.get()
            instance.session_id = session_id
            self.active_agents[instance.instance_id] = instance
            return instance
        
        # Create new instance (slower)
        instance = await self._create_agent_instance(config)
        await instance.initialize_for_session(session_id)
        self.active_agents[instance.instance_id] = instance
        return instance
    
    async def release_agent(self, instance_id: str):
        """Release agent back to pool or terminate."""
        
        instance = self.active_agents.pop(instance_id, None)
        if not instance:
            return
        
        config_hash = self._hash_config(instance.config)
        pool = self.warm_pools.get(config_hash)
        
        # Reset instance state
        await instance.reset()
        
        # Return to pool if space available
        if pool and pool.qsize() < self.max_pool_size:
            await pool.put(instance)
        else:
            await instance.terminate()
```

### 13.5 Load Balancing Strategy

```mermaid
flowchart TB
    subgraph LB["Global Load Balancer"]
        Router["Request Router"]
    end
    
    subgraph Nodes["GPU Nodes"]
        Node1["Node 1\n10 meetings max\n(Current: 8)"]
        Node2["Node 2\n10 meetings max\n(Current: 6)"]
        Node3["Node 3\n10 meetings max\n(Current: 0)"]
        NodeN["Node N\n..."]
    end
    
    subgraph Scaling["Auto-Scaling"]
        Monitor["Resource Monitor"]
        ScaleUp["Scale Up\n(>80% capacity)"]
        ScaleDown["Scale Down\n(<30% capacity)"]
    end
    
    Router -->|Route to least loaded| Node1 & Node2 & Node3 & NodeN
    Node1 & Node2 & Node3 --> Monitor
    Monitor --> ScaleUp
    Monitor --> ScaleDown
```

---

## 14. Metering & Billing

### 14.1 Credit Consumption Model

```mermaid
flowchart TB
    subgraph Metering["Metering Components"]
        Audio["Audio Processing"]
        AI["AI Processing"]
        Storage["Storage"]
        Features["Premium Features"]
    end
    
    subgraph Rates["Credit Rates"]
        STT["STT:\n1 credit / minute"]
        TTS["TTS:\n2 credits / minute / agent"]
        LLM["LLM:\n5 credits / 1K tokens"]
        StorageRate["Storage:\n0.1 credit / MB / day"]
        RecordingRate["Recording:\n10 credits / meeting"]
    end
    
    subgraph Example["Example: 30min, 4 Agents"]
        Calc["Calculation:\nSTT: 30 × 1 = 30\nTTS: 30 × 2 × 4 = 240\nLLM: ~100 tokens/min × 30 × 5 = 150\nRecording: 10\nTotal: 430 credits"]
    end
    
    Audio --> STT
    AI --> TTS & LLM
    Storage --> StorageRate & RecordingRate
    STT & TTS & LLM & StorageRate & RecordingRate --> Calc
```

### 14.2 Pricing Tiers

| Tier | Monthly Credits | Price (SAR) | Multi-Agent |
|------|-----------------|-------------|-------------|
| **Free** | 0 | 0 | ❌ |
| **Starter** | 5,000 | 99 | 3 agents max |
| **Professional** | 25,000 | 399 | 5 agents max |
| **Business** | 100,000 | 1,499 | 8 agents max |
| **Enterprise** | Unlimited | Custom | Unlimited |

### 14.3 Billing Integration

```python
class MeetingMeteringService:
    """Track and bill credit consumption for meetings."""
    
    def __init__(self, billing_client: BillingClient):
        self.billing = billing_client
        self.active_sessions: Dict[str, SessionMeter] = {}
    
    async def start_session_metering(self, session_id: str, user_id: str):
        """Initialize metering for a new meeting session."""
        
        meter = SessionMeter(
            session_id=session_id,
            user_id=user_id,
            started_at=datetime.utcnow(),
            counters={
                "stt_minutes": 0.0,
                "tts_minutes_per_agent": defaultdict(float),
                "llm_input_tokens": 0,
                "llm_output_tokens": 0,
                "recording_enabled": False,
                "storage_mb": 0.0
            }
        )
        
        self.active_sessions[session_id] = meter
        
        # Reserve estimated credits
        estimated_credits = await self._estimate_credits(session_id)
        await self.billing.reserve_credits(user_id, estimated_credits)
    
    async def record_stt_usage(self, session_id: str, duration_seconds: float):
        """Record STT usage."""
        meter = self.active_sessions.get(session_id)
        if meter:
            meter.counters["stt_minutes"] += duration_seconds / 60
    
    async def record_tts_usage(
        self,
        session_id: str,
        agent_id: str,
        duration_seconds: float
    ):
        """Record TTS usage per agent."""
        meter = self.active_sessions.get(session_id)
        if meter:
            meter.counters["tts_minutes_per_agent"][agent_id] += duration_seconds / 60
    
    async def record_llm_usage(
        self,
        session_id: str,
        input_tokens: int,
        output_tokens: int
    ):
        """Record LLM token usage."""
        meter = self.active_sessions.get(session_id)
        if meter:
            meter.counters["llm_input_tokens"] += input_tokens
            meter.counters["llm_output_tokens"] += output_tokens
    
    async def finalize_session_billing(self, session_id: str):
        """Calculate and charge final credit consumption."""
        
        meter = self.active_sessions.pop(session_id, None)
        if not meter:
            return
        
        # Calculate credits
        credits = self._calculate_total_credits(meter)
        
        # Charge actual usage
        await self.billing.charge_credits(
            user_id=meter.user_id,
            amount=credits,
            description=f"Multi-agent meeting: {session_id}",
            metadata={
                "session_id": session_id,
                "duration_minutes": self._get_duration(meter),
                "breakdown": meter.counters
            }
        )
        
        return credits
    
    def _calculate_total_credits(self, meter: SessionMeter) -> int:
        """Calculate total credits consumed."""
        
        # STT: 1 credit per minute
        stt_credits = int(meter.counters["stt_minutes"] * 1)
        
        # TTS: 2 credits per minute per agent
        tts_credits = sum(
            int(minutes * 2)
            for minutes in meter.counters["tts_minutes_per_agent"].values()
        )
        
        # LLM: 5 credits per 1000 tokens
        total_tokens = (
            meter.counters["llm_input_tokens"] +
            meter.counters["llm_output_tokens"]
        )
        llm_credits = int(total_tokens / 1000 * 5)
        
        # Recording: 10 credits flat fee
        recording_credits = 10 if meter.counters["recording_enabled"] else 0
        
        return stt_credits + tts_credits + llm_credits + recording_credits
```

### 14.4 Real-Time Credit Display

```yaml
WebSocket Event: credit_update

{
  "type": "credit_update",
  "session_id": "sess_xxx",
  "current_usage": {
    "stt_credits": 15,
    "tts_credits": 120,
    "llm_credits": 45,
    "total_credits": 180
  },
  "estimated_total": 250,
  "remaining_credits": 4820,
  "projected_end_cost": 250
}
```

---

## Appendix A: Glossary

| Term | Definition |
|------|------------|
| **Meeting Room** | Persistent configuration for a multi-agent discussion |
| **Session** | Active instance of a meeting room |
| **Agent** | AI participant with specific persona and expertise |
| **Orchestrator** | Central coordinator managing turns and flow |
| **Turn** | Period when one participant has the speaking floor |
| **Discussion Mode** | Algorithm for determining turn order |
| **Relevance Score** | 0-1 score indicating agent's relevance to topic |
| **Knowledge Base** | RAG-accessible documents for an agent |
| **Composite Recording** | Single audio file with all participants |
| **Egress** | LiveKit feature for recording/saving media |

---

## Appendix B: Error Handling

```python
class MeetingErrorCodes:
    """Error codes for meeting room operations."""
    
    # Room errors
    ROOM_NOT_FOUND = "MR001"
    ROOM_ALREADY_EXISTS = "MR002"
    ROOM_INVALID_CONFIG = "MR003"
    
    # Session errors
    SESSION_NOT_FOUND = "MS001"
    SESSION_ALREADY_ACTIVE = "MS002"
    SESSION_START_FAILED = "MS003"
    SESSION_MAX_DURATION_EXCEEDED = "MS004"
    
    # Agent errors
    AGENT_NOT_FOUND = "MA001"
    AGENT_INIT_FAILED = "MA002"
    AGENT_MAX_REACHED = "MA003"
    
    # Resource errors
    INSUFFICIENT_CREDITS = "MR001"
    GPU_UNAVAILABLE = "MR002"
    RATE_LIMIT_EXCEEDED = "MR003"
    
    # LiveKit errors
    LK_CONNECTION_FAILED = "LK001"
    LK_ROOM_FULL = "LK002"
    LK_TRACK_FAILED = "LK003"
```

---

**Document Control**

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2025-03-12 | Sawt AI Engineering | Initial comprehensive LLD |

---

*This document is a living specification. Updates should be tracked in version control and communicated to all stakeholders.*
