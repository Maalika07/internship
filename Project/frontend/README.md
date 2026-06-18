# UGOCC Frontend

Next.js + Tailwind frontend for the Unified Ground Operations Command Center.
The previous static frontend is preserved in `legacy-static/`.

## Run locally

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:3000`.

The frontend expects the FastAPI backend at `http://127.0.0.1:8000`.
To use another backend URL, create `.env.local`:

```bash
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000
NEXT_PUBLIC_WS_BASE_URL=ws://127.0.0.1:8000
```

## Useful commands

```bash
npm run build
npm run lint
```
