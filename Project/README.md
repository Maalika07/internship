# UGOCC — Unified Ground Operations Command Center

An AI-powered smart-airport platform with three portals: **Passenger**, **Crew / Ground Operations**, and **Admin**.

Backend: FastAPI (Python) · Frontend: Next.js 16 + React 19 + Tailwind CSS 4 · AI: Groq LLM, LangGraph, FAISS RAG, Whisper voice, Neo4j graph (all optional).

Every external dependency is optional: without a Groq key, Neo4j, or Whisper the platform still boots and serves deterministic local fallbacks.

---

## Project layout

```
backend/           FastAPI app, AI phases 1-11, routers, SQLAlchemy models
frontend/          Next.js App Router UI (passenger, crew, admin, ground ops)
tests/             pytest API + service test suite
run.py             interactive CLI for the agentic pipeline
validate_project.py  end-to-end validation for all phases
```

## Prerequisites

- Python 3.10+
- Node.js 20+
- (Optional) MariaDB for persistent storage, Neo4j for the graph layer

---

## 1. Configure

```bash
# Windows
copy .env.example .env
# macOS / Linux
cp .env.example .env
```

Set at least `SECRET_KEY`. `GROQ_API_KEY` is optional — without it, answers come from the local extractive RAG fallback.

Key settings (all have safe defaults):

| Variable | Default | Purpose |
|---|---|---|
| `SECRET_KEY` | dev fallback | JWT signing key — **change in production** |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `120` | Access-token lifetime |
| `DATABASE_URL` | SQLite | Set to a MariaDB URL for persistent storage |
| `CORS_ORIGINS` | `http://localhost:3000,...` | Allowed browser origins |
| `EXPOSE_2FA_CODES` | `0` | `1` returns the OTP in the API response (demo only) |
| `GROQ_API_KEY` | empty | Enables LLM answers; empty = extractive fallback |
| `WHISPER_MODEL` | `base` | Local voice transcription model |
| `NEO4J_URI` / `NEO4J_USERNAME` / `NEO4J_PASSWORD` | empty | Graph backend; empty = local graph |
| `HOST` / `PORT` / `RELOAD` | `127.0.0.1` / `8000` / `0` | HTTP server binding |

## 2. Backend

```bash
pip install -r backend/requirements.txt

# from the project root
python -m backend.main          # equivalent to uvicorn backend.main:app

# or from inside backend/
cd backend
uvicorn main:app --reload --port 8000
```

API docs: http://localhost:8000/docs · Health: http://localhost:8000/api/health

The first request builds the knowledge base and trains the RL agent; later starts reuse the cached artifacts.
If MariaDB is unreachable the app falls back to `backend/ugocc_local.db` (SQLite) automatically.

## 3. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000

The UI reads the backend location from `frontend/.env.local`:

```bash
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
NEXT_PUBLIC_WS_BASE_URL=ws://localhost:8000
```

`NEXT_PUBLIC_API_URL` is still accepted as a legacy alias.

---

## Portals

| Route | Portal | What it does |
|---|---|---|
| `/` | Passenger | AI journey planner, RAG airport assistant, service directory |
| `/auth` | Sign-in hub | Passenger register/login + 2FA; crew login with Employee ID, password, department key + OTP |
| `/crew/login` → `/crew` | Crew | Live ops dashboard, AI copilot, voice queries, digital twin |
| `/admin/login` → `/admin` | Admin | Global KPIs, flight volume charts, terminal load, security watchlist |
| `/ground-ops` | Ground Ops | Nine department dashboards, broadcasts, flight date browser |
| `/passenger` | Redirect | Stable link target that forwards to `/` |

## Demo accounts

```bash
# from the project root
python -m backend.seed_db         # EMP1001 / password123, ADMIN1 / admin123
python -m backend.populate_crew   # EMP2000-EMP2089, one per department
```

- **Crew portal** (`/crew/login`): `EMP1001` / `password123`
- **Admin portal** (`/admin/login`): `ADMIN1` / `admin123`
- **Crew sign-in hub** (`/auth`): Employee ID + password + department secret key

Department secret keys live in `backend/data/crew_secret_keys.txt` (e.g. `FLT-GOLF-1173` for Flight Operations).
`populate_crew` sets each generated crew member's password to their department key, so only the key is needed in the quick crew portal.

The OTP is printed in the backend console. Set `EXPOSE_2FA_CODES=1` to also show it in the UI during demos.

---

## Tests and validation

```bash
python -m pytest -q                    # API + service tests
python validate_project.py             # end-to-end check of phases 1-11
```

Frontend checks:

```bash
cd frontend
npx tsc --noEmit
npm run lint
npm run build
```

## CLI (agentic pipeline demo)

```bash
python run.py                                  # interactive menu
python run.py --query "Why is flight AI304 operationally high risk?"
python run.py --voice-text "Which flights are at risk in fog?"
```

## Troubleshooting

- **Backend won't start** — check the `[DB]` line in the console for the active database. Missing `GROQ_API_KEY` only affects answer quality, not the dashboards.
- **Frontend shows "Backend offline"** — confirm FastAPI is running on port 8000 and `NEXT_PUBLIC_API_BASE_URL` matches.
- **Voice features** — install `openai-whisper` + `imageio-ffmpeg`; all other features work without them.
- **Neo4j unreachable** — navigation and graph queries automatically use the local in-memory graph.
