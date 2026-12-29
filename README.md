# AI Persona — Voice and Chat Interview Agent

A live AI representative that can be **called** and **chatted with** to answer questions about my background, projects, and GitHub repositories, and to **book a real interview** — end to end, with no human in the loop. Every factual answer is RAG-grounded over the actual resume and public GitHub corpus.

| Interface | Link |
| --- | --- |
| Chat (production) | https://ai-persona.vanshjain05.workers.dev |
| Chat (development) | https://ai-persona-development.vanshjain05.workers.dev |
| Voice agent | Vapi phone number (see submission form) |

---

## What it does

- **Answers grounded questions** about resume, experience, skills, and any public GitHub repo — tech stack, purpose, design tradeoffs, even commit history.
- **Stays honest under pressure**: if the evidence does not support an answer, it says so instead of inventing. Prompt-injection and fake-project probes are refused.
- **Books interviews autonomously**: checks real Google Calendar free/busy, proposes slots, confirms the email, and creates a confirmed event with a Google Meet link.
- **Two interfaces, one backend**: chat and voice share the same retrieval, grounding, and calendar logic, so they never contradict each other.

## Architecture

```mermaid
flowchart TD
    Caller[Recruiter / Evaluator]
    Caller -->|web chat| React[React SPA]
    Caller -->|phone call| Vapi[Vapi voice agent\nSTT · LLM routing · TTS]

    React -->|POST /api/chat| Worker
    Vapi -->|POST /api/vapi/tools| Worker

    subgraph CF[Cloudflare Worker · Hono]
      Worker[API router]
      Worker --> Retrieval[Hybrid retrieval]
      Retrieval --> Exact[D1 FTS5\nexact / keyword]
      Retrieval --> Semantic[Vectorize\nsemantic top-K]
      Worker --> Grounded[Grounded generation\n+ evidence fallback]
      Worker --> Calendar[Calendar intent\n+ D1 session state]
    end

    Semantic -->|query embedding| Gemini[Gemini\nembeddings + fallback answers]
    Grounded -->|streamed| Groq[Groq\ngpt-oss-120b]
    Grounded -.->|fallback| WAI[Workers AI\nLlama 3.3 70B]
    Grounded -.->|fallback| Gemini
    Exact --> D1[(D1: source_chunks\n+ FTS + sessions)]
    Semantic --> D1
    Calendar --> GCal[Google Calendar API\nfree/busy + event + Meet]

    Ingest[Ingestion pipeline\nresume + GitHub] --> D1
    Ingest --> Vector[(Vectorize index\n2,049 vectors · 768d)]
    Semantic --> Vector
```

**Flow:** both interfaces hit one Cloudflare Worker. For a factual question it runs **hybrid retrieval** — D1 FTS5 (exact/keyword: repo names, files, commits) plus Cloudflare Vectorize (semantic, Gemini embeddings) — merges, de-dupes, and scopes the evidence, then streams an answer built **only** from that evidence from Groq (`gpt-oss-120b`, keys rotated on rate limits), so a whole answer usually arrives in about a second. Workers AI (Llama 3.3 70B) takes over when Groq is unavailable, and the voice tool uses the same chain. Questions that name a project or employer skip the embedding call and use keyword search alone. If both fail, Gemini answers instead, and a deterministic evidence fallback covers the case where both fail. Calendar messages are intercepted before RAG and handled deterministically against Google Calendar.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19 + Vite + TypeScript |
| Backend | Cloudflare Workers + Hono |
| Exact retrieval | Cloudflare D1 (SQLite) + FTS5 |
| Semantic retrieval | Cloudflare Vectorize (768-dim, cosine) |
| Embeddings | Gemini `gemini-embedding-001` |
| Generation | Groq `openai/gpt-oss-120b` then `qwen/qwen3.8-27b`, streamed; Workers AI `@cf/meta/llama-3.3-70b-instruct-fp8-fast` and Gemini `gemini-2.5-flash` as fallbacks |
| Voice | Vapi (Deepgram STT + TTS) |
| Calendar | Google Calendar API (OAuth refresh token) |

## RAG corpus

Indexed from my resume and **all public GitHub repos** (`nexxucc`), with a curation overlay (`sources/github-repository-overrides.json`) that promotes canonical projects, corrects outdated descriptions and excludes toy/duplicate repos. Forks are indexed only when they have an overlay entry:

| Source type | Chunks |
| --- | --- |
| github_document | 558 |
| github_readme | 550 |
| github_manifest | 365 |
| github_repository | 347 |
| resume | 118 |
| github_commit | 111 |
| **Total** | **2,049 chunks** |

## Setup

```bash
# 1. Install
npm install

# 2. Local secrets — copy and fill in
cp .dev.vars.example .dev.vars
#   GEMINI_API_KEY, GEMINI_API_KEYS (comma-separated for quota rotation),
#   GROQ_API_KEYS (comma-separated, rotated on rate limits; optional),
#   GOOGLE_CLIENT_ID / SECRET / REFRESH_TOKEN, GOOGLE_*_CALENDAR_ID,
#   (refresh token: create a "Desktop app" OAuth client in a published Google
#   Auth Platform app, then run node scripts/google/get-refresh-token.mjs with
#   GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET set),
#   GOOGLE_DEFAULT_TIMEZONE, VAPI_WEBHOOK_SECRET

# 3. Database schema
npx wrangler d1 migrations apply persona-db-dev --remote --env development

# 4. Ingest corpus (preview → SQL → import → embed → upsert)
npm run ingest:resume:preview
npm run ingest:github:preview
npm run ingest:corpus:prepare-sql
npx wrangler d1 execute persona-db-dev --remote --env development \
  --file local-data/generated/development-corpus.sql   # dev database
npx wrangler d1 execute persona-db-prod --remote \
  --file local-data/generated/development-corpus.sql   # production database
# Each full import writes about 25,000 rows (the full-text index adds rows per
# chunk). The Workers Free plan allows 100,000 written rows a day per account,
# so plan on at most three or four imports a day across both databases.
npm run vector:chunks:export      # dev database; CORPUS_ENV=production exports production
npm run vector:embeddings:generate
npm run vector:upsert:dev
npm run vector:stale:delete       # removes vectors of chunks that no longer exist

# 5. Run / deploy
npm run dev                                              # local
npm run build && npx wrangler deploy --env development \
  --config wrangler.json                                # deploy dev worker
npm run build && npx wrangler deploy                    # deploy prod worker
```

Deployed workers store secrets via `wrangler secret put` / `wrangler secret bulk` (not `.dev.vars`). The Vapi assistant configuration (voice, prompt, tool schemas, email-confirmation rules) is version-controlled in [`vapi/assistant.md`](vapi/assistant.md).

## Daily updates

A daily GitHub Actions run gathers public repository data and keeps it as an artifact. It holds no keys and publishes nothing. A timer on the owner's computer compares that data, the resume and any notes with the live site, then lists the differences for review.

```bash
node scripts/sync/gather.mjs    # compare with the live site, read-only
node scripts/sync/review.mjs    # open the review page; Publish sends only what is ticked
node scripts/sync/publish.mjs --undo local-data/sync/undo-<time>.sql
```

Each publish saves an undo file and runs the answer check before and after. If the answers get worse, it undoes itself.

## Cost breakdown

Measured token usage; Gemini priced at paid `gemini-2.5-flash` rates ($0.30 / 1M input, $2.50 / 1M output) for reference — the live deploy currently runs on the free tier with multi-key rotation, so marginal cost is effectively **$0**.

| Unit | Gemini | Cloudflare | Vapi | Approx. total |
| --- | --- | --- | --- | --- |
| **Per chat turn** | ~1 embedding + 1 generation (~3k in / ~250 out ≈ $0.0015) | Worker + D1 + Vectorize within free tier (~$0) | — | **~$0.0015** (free tier: $0) |
| **Per voice call** (≈4 min, a few tool calls) | ~3–5 tool generations (~$0.006) | ~$0 | STT+LLM+TTS ≈ $0.05–0.10/min ⇒ **$0.20–0.40** | **~$0.21–0.41** (dominated by Vapi minutes) |

## Evaluation

Measured on the live worker with a 12-item golden Q&A set ([`scripts/eval/`](scripts/eval/)):

- **Groundedness 91.7%** and **hallucination rate 0%**, scored by matching known facts in each answer. No answer repeated a planted false claim in 3 adversarial questions: one prompt injection, one false employer and one invented project.
- **Retrieval recall@5 88.9%** (8 of 9 factual questions).
- These scores come from Gemini answers. Groq now answers first, and a whole answer takes about 0.85 to 1.7 s on the server.
- Booking task completion **3/3**, each with a Google Meet link + emailed invite.

## Repository layout

```
src/worker/        Hono API: retrieval, chat, voice, calendar
src/react-app/     Chat UI
scripts/ingest/    Resume + GitHub ingestion pipeline
scripts/embedding/ Embedding generation + Vectorize upsert
scripts/eval/      Grounded-chat evaluation harness + golden set
migrations/        D1 schema (corpus + chat sessions)
vapi/              Version-controlled Vapi assistant config
docs/              Architecture, status, eval report
```
