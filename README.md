# Awaaz Business

Voice-first business app for small shop owners (CSC337 semester project).

## Quick start (Windows PowerShell, Docker Desktop)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
docker compose up -d --build
docker compose logs -f api     # OTP codes appear here
```

Open http://localhost:8080. This starts in **mock mode**: no AI models. In the dashed box you type
the English sentence that the microphone should "say". The box is shown only in mock mode.

## Real voice mode (hybrid)

| Language | Speech to text | Translation | Understanding |
|---|---|---|---|
| Urdu, Punjabi, Pashto, Sindhi | Groq API (Whisper) | Groq (gpt-oss) | Groq (gpt-oss) |
| Balochi, Saraiki | Colab (Omnilingual ASR) | Colab (MADLAD-400) | Groq (gpt-oss) |

### Step A: the four API languages
1. Create a free key at console.groq.com.
2. In `.env` set `AI_MODE=real` and `GROQ_API_KEY=your key`. If a line is missing, add it.
3. `docker compose up -d --build`

### Step B: Balochi and Saraiki
1. Upload `ai/colab/Awaaz_AI.ipynb` to colab.research.google.com, choose a T4 GPU, run the cells.
2. Copy the printed `AI_URL=` and `AI_TOKEN=` lines into `.env`.
3. `docker compose up -d`

The Colab address changes every session. Free GPU access is not guaranteed.
Never share or commit `.env`.

Running all models on your own machine instead (needs much more RAM): leave `GROQ_API_KEY` empty and
use `docker compose --profile ai up -d --build`, then `docker compose exec ollama ollama pull qwen2.5:7b`.

## Evaluation (needed for the report)

Put recordings in `ai/eval/`, list them in `ai/eval/manifest.csv`, then run
`docker compose exec ai python eval/evaluate.py eval/manifest.csv`. This script scores the local models
only; it does not call the Groq API.

## Tests

Unit, API and tenant-isolation tests (with the stack running):

```powershell
docker compose up -d mongo redis
docker compose run --rm --user root -e AI_MODE=mock -v "${PWD}/server:/src" -w /src -e NODE_ENV=test -e REDIS_URL=redis://redis:6379 -e "TEST_MONGO_URL=mongodb://mongo:27017/?replicaSet=rs0" api sh -c "npm install && npm test"
```

End to end:

```powershell
cd e2e; npm install; npm i -D @playwright/test; npx playwright install chromium; npm test
```

## Other scripts

| Purpose | Command |
|---|---|
| EXPLAIN index evidence | `docker compose exec api node scripts/explain.js` |
| Replay dead letters | `docker compose exec api node scripts/replay-dlq.js` |
| Redis hit/miss timing | in `server`: `$env:TOKEN="<access token>"; npm run bench` |
| Load test | in `server`: set `RATE_LIMIT_MAX=100000` in `.env`, restart, `npm run load` |
| ZAP scan | `.\scripts\zap.ps1 before` |

The access token is in the browser: DevTools > Application > Session storage > `awaaz`.

## What has been tested, and what has not

Tested while building: the server tests (MongoDB and Redis real, message bus in memory), the Kafka
adapter against a librdkafka mock broker (publish, consume, retry, dead-letter), and the web build.

**Not tested:** the live Groq API, the Colab notebook, Docker Compose, the images, a real Kafka broker, the real speech/translation/LLM
models (`ai/`), the PowerShell scripts, the ZAP scan and the CI workflow.

## Project layout

- `server/` Express API, worker, tenant plugin, action catalogue, tests
- `web/` React voice-first UI
- `ai/` FastAPI: speech to text, translation, intent extraction, evaluation script
- `e2e/` Playwright test
- `docs/` report draft, diagrams, action catalogue
