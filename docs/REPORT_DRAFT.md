# Awaaz Business — Project Report (draft)

> Convert to Word, add title page, table of contents, page numbers and screenshots.
> Everything marked TODO needs YOUR own results. Check every statement against the code.

## 1. Introduction
Many small shop owners in Pakistan are not comfortable with typed English software. This system lets
them run the business by voice in their own language, with a confirmation step before anything changes.

**Functional requirements:** phone OTP login; voice commands; confirm/cancel; customers, invoices,
payments, discounts, stock, reminders, questions; customer view with live notifications.
**Non-functional:** tenant isolation; no typing for owners; works on a phone; voice may fail without
breaking the rest; raw audio deleted after processing.

## 2. Architecture
(Draw.io: Arrange > Insert > Advanced > Mermaid)

### Components
```mermaid
flowchart LR
  Web[React web] --> Nginx --> API[Express API + Socket.IO]
  API --> Mongo[(MongoDB)]
  API --> Redis[(Redis)]
  API <--> Kafka[(Kafka)]
  Kafka <--> Worker[Worker: pipeline, executor, notification, audit]
  Worker --> Mongo
  Worker --> Groq[Groq API]
  Worker --> Colab[Colab model service]
```

### Voice pipeline
```mermaid
sequenceDiagram
  Owner->>API: audio
  API->>Kafka: voice.command.received
  Kafka->>Worker: pipeline group
  Worker->>AI: speech to text, translate, extract JSON
  Worker->>Worker: schema validation
  Worker->>Kafka: command.interpreted
  API-->>Owner: ready to confirm (Socket.IO)
  Owner->>API: confirm
  API->>Kafka: command.confirmed
  Kafka->>Worker: executor group (one transaction)
  Worker->>Kafka: invoice.created / payment.recorded
```

### Kafka event flow
```mermaid
flowchart LR
  R[voice.command.received] --> P{{pipeline}} --> I[command.interpreted]
  C[command.confirmed] --> E{{executor}} --> D[invoice.created, payment.recorded, business.events]
  D --> N{{notification}} --> M[notification.created]
  I --> RT{{realtime}}
  D --> RT
  M --> RT
  P -. 3 failures .-> X[dead-letter]
  E -. 3 failures .-> X
  R --> A{{audit}}
  D --> A
```

### Data model
```mermaid
erDiagram
  BUSINESS ||--o{ CUSTOMER : has
  BUSINESS ||--o{ PRODUCT : has
  BUSINESS ||--o{ COMMAND : has
  CUSTOMER ||--o{ INVOICE : receives
  CUSTOMER ||--o{ PAYMENT : makes
  CUSTOMER ||--o{ REMINDER : gets
  CUSTOMER ||--o{ NOTIFICATION : gets
  CUSTOMERLINK }o--|| CUSTOMER : "phone lookup"
```

### Deployment
```mermaid
flowchart TB
  Browser --> web[web :8080] --> api
  subgraph Docker Compose
    web; api; worker; mongo; redis; kafka; ai; ollama
  end
```

## 3. AI pipeline
Stages: speech to text, translation to English, intent extraction (JSON), strict schema validation.
The action catalogue is in `ACTION_CATALOGUE.md`.

| Stage | Model / tool | Used for | Licence (verify on the model page) |
|---|---|---|---|
| Speech to text | Whisper large v3 on Groq free tier | Urdu, Punjabi, Pashto, Sindhi | MIT |
| Speech to text | Meta Omnilingual ASR `omniASR_LLM_300M` on Colab | Balochi, Saraiki | Apache 2.0 |
| Translation | gpt-oss-120b on Groq | API languages | Apache 2.0 |
| Translation | MADLAD-400 3B with CTranslate2 | Balochi, Saraiki | Apache 2.0, MIT |
| Intent extraction | gpt-oss-120b on Groq (Qwen2.5 on Ollama if no key) | all | Apache 2.0 |
| Audio decoding | ffmpeg | model service | LGPL/GPL |

Why hybrid: the API is light enough for a small laptop, but Whisper has no Balochi or Saraiki.

TODO: add exact versions from your run.

**Safety:** only catalogue actions can run; strict schemas; owner confirmation; pending commands expire;
missing details are asked for; unsupported requests are answered honestly and logged.

**Confidence:** for API languages, Whisper's no-speech probability and average log probability are used.
For Balochi and Saraiki only silence or an empty transcript is detected. State this as a limitation.

### Evaluation (TODO: record at least 10 commands per language, then run ai/eval/evaluate.py)
| Language | Samples | CER | WER | Intent accuracy |
|---|---|---|---|---|
| TODO | | | | |

TODO: discuss failures.

## 4. Implementation
TODO: screenshots and short code excerpts: `tenantPlugin.js`, `catalogue.js`, `validate.js`,
`consumers/index.js` (idempotency, outbox), `cache.js`.

## 5. Multi-tenancy and security
Shared database with `tenantId`; one Mongoose plugin enforces it and fails closed. The tenant comes
only from the JWT. Kafka messages are keyed by tenant; Socket.IO rooms are per tenant.

**Audio retention:** raw audio is deleted as soon as it is processed (or fails); a sweeper in the API
removes anything older than 10 minutes.
In real mode audio leaves the computer: to Groq (four languages) or through a Cloudflare tunnel to
Colab (two languages). Tell users this, and use only consenting speakers.

| Threat | Protection |
|---|---|
| Reading another shop's data | tenant plugin, tenant from token |
| OTP guessing | hashed, 5 minute expiry, 5 attempts, 3 sends per 15 minutes |
| Token reuse | 15 minute access token, rotating refresh token |
| Harmful model output / prompt injection | catalogue allow-list, strict schema, confirmation |
| Large or fake uploads | 2 MB limit, file signature check, 30 s limit |
| Replayed events | idempotency key inside a transaction |
| Data in logs | phone numbers masked |

Known limits: an owner and a customer use separate OTP logins; tokens are kept in session storage;
`/metrics` is only exposed on localhost. TODO: ZAP before and after results, each finding fixed or justified.

## 6. Performance and tests
TODO: Redis hit vs miss (`npm run bench`), EXPLAIN output, load test, test run screenshots.

## 7. Deployment, privacy, limitations
TODO: monitoring (`/health`, `/metrics`). Limitations: machine translation errors, names may be
misheard, CPU speed, UI labels need native-speaker review, no real SMS.

## 8. Appendix
Repository link: TODO. Setup: see README.
**AI assistants used:** Claude (Anthropic): generated the initial code, tests and this report draft.
TODO: add what you changed and any other tools.
