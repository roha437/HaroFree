# HaroFree V2

Turn vague client requests into evidence-backed project briefs with local rule-based analysis, contradiction detection, deliverables checklists, prioritised clarification questions, and real PDF/Markdown/Text export.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. No login, database, or API key is required for the complete local workflow.

## Commands

- `npm run dev` — start the development server on port 3000
- `npm run lint` — TypeScript type check (`tsc --noEmit`)
- `npm run build` — production build via Vite
- `npx --yes tsx --test src/lib/analyzer.test.ts` — run local analyser unit tests
- `npx --yes tsx --test src/lib/exportModel.test.ts` — run export document model unit tests

## Architecture Overview

- **Single source of truth**: React reducer store (`src/state/projectStore.tsx`) holds the immutable original message, draft input, active analysis mode, findings (with verified UTF-16 evidence offsets), manual overrides, tasks, clarification questions, 13 brief sections, export selection, and undo/redo history in memory. Only the light/dark theme preference is stored in `localStorage`.
- **Local rule-based analyser**: Pure TypeScript module (`src/lib/analyzer.ts`) parses requests offline with zero backend calls. Every evidence span is verified via `original.slice(start, end) === quote`.
- **Optional Remote AI Mode (Proposed Contract)**: Set `VITE_API_BASE_URL` to the public URL of a Python FastAPI service implementing the proposed contract below. Never put Gemini or other LLM secrets in `VITE_*` variables.

### Proposed Backend Contract

- **Endpoint**: `POST {VITE_API_BASE_URL}/api/v1/analyze`
- **Request JSON**:
  ```json
  {
    "text": "Redacted or approved client request text",
    "language": "en"
  }
  ```
- **Response JSON**:
  ```json
  {
    "mode": "ai",
    "findings": [
      {
        "id": "string",
        "category": "string",
        "title": "string",
        "value": "string",
        "status": "confirmed | unclear | missing",
        "scope": "included | excluded | optional | future",
        "evidence": [{ "quote": "exact substring", "start": 0, "end": 15 }],
        "explanation": "string",
        "conflictGroup": "optional string",
        "domainTag": "optional string"
      }
    ]
  }
  ```
  All returned findings are validated with Zod (`src/lib/schema.ts`), and evidence spans are checked against the submitted text before confirmation is accepted. Remote processing never runs unless the user explicitly enables it and approves the exact outgoing text.

## Reference Materials & Missing Export

All 21 screens from `HaroFree-21-Screens.pdf` and `HaroFree-Build.txt` were reviewed. `02_mobile_analysis_workspace` was absent from the Stitch export, so it is implemented responsively using desktop/tablet `02` layouts plus mobile `03` bottom navigation, with a sticky **Analyse Request** button above the bottom bar at 320–390px.

## Known Limitations

- Local rule-based extraction uses deterministic English heuristics; nuanced phrasing, typos, or non-English requests may fall back to "To be confirmed" with discovery questions rather than guessing.
- Remote AI analysis requires deploying a separate backend implementing the contract above.
- No persistence across page reloads by design: client messages stay in browser memory only.
