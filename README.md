# HaroFree

### Clarity before creation.

An AI-assisted project scope clarification platform that transforms vague client requests into clear, editable and evidence-backed project briefs.

[Live Website](https://harofree-129334971845.asia-east1.run.app/) | [Try HaroFree](https://harofree-129334971845.asia-east1.run.app/#/workspace) | [Backend Health](https://harofree-129334971845.asia-east1.run.app/api/v1/health)

---

## Hackathon Information

| Category | Details |
|---|---|
| Event | CodeWarriors India 2026 |
| Organiser | We Code Coders |
| Team Name | Lighting star |
| Project Name | HaroFree |
| Problem Statement | BriefReady – Project Brief Review |
| Submission Stage | Round 2 — The Build |

---

## 1. Problem Statement

Freelancers, developers, designers and small teams frequently receive incomplete project requests through emails, messaging applications and informal conversations.

Consider the following client request.

> Build a modern website quickly.

This request leaves several important decisions unanswered.

- How many pages are required?
- What functionality should be included?
- Who will provide the content?
- What does modern mean to the client?
- What is the actual deadline?
- How will project completion be evaluated?

Unresolved requirements can lead to misunderstandings, scope creep, repeated revisions, unexpected costs and delivery delays.

HaroFree helps identify these uncertainties before development begins.

---

## 2. Proposed Solution

HaroFree analyses an unstructured client request and converts it into a structured project brief while preserving the client's original wording.

The platform separates explicit requirements from ambiguous statements, missing decisions, contradictions and future possibilities.

Every generated brief remains editable and subject to human review.

### Core principles

- Evidence-backed requirement extraction
- Transparent identification of uncertainty
- No silent assumption of missing requirements
- Human-controlled decisions
- Privacy-conscious processing
- Accessible local analysis without an API key

---

## 3. Live Demonstration

**Website**

https://harofree-129334971845.asia-east1.run.app/

No registration is required.

### Try this sample request

> I need a modern three-page website for my bakery with Home, About, Menu, Gallery and Contact pages. Include a contact form. I will provide the photographs. My maximum budget is ₹30,000. I need it ASAP. We might add online ordering in the future.

### Expected interpretation

| Requirement | Classification |
|---|---|
| Bakery website | Confirmed |
| Contact form | Confirmed |
| Client-provided photographs | Confirmed |
| ₹30,000 maximum budget | Confirmed constraint |
| Modern design | Unclear |
| ASAP deadline | Unclear |
| Three pages versus five named pages | Conflict |
| Online ordering | Future scope |
| Hosting responsibility | Missing |
| Acceptance criteria | Missing |

The conflicting page count should remain unresolved until the client clarifies the intended structure.

---

## 4. Product Workflow

1. Paste a client project request.
2. Review and optionally mask sensitive information.
3. Select Local Analysis or Gemini AI + Local Verification.
4. Approve outgoing text when using Gemini.
5. Extract and classify project requirements.
6. Review supporting evidence and contradictions.
7. Edit the structured project brief.
8. Manage confirmed deliverables.
9. Generate prioritised client clarification questions.
10. Copy or export the reviewed document.

---

## 5. Key Features

### Evidence-backed requirement extraction

Each supported requirement is linked to the relevant phrase in the original client message.

Users can inspect the evidence behind individual findings.

### Requirement classification

| Status | Meaning |
|---|---|
| 🟢 Confirmed | Explicitly supported by the client request |
| 🟠 Unclear | Mentioned but insufficiently defined |
| 🔴 Missing | An important decision remains unstated |
| 🟣 Conflict | Two or more requirements contradict each other |
| ⚪ Excluded | Explicitly excluded from current scope |
| 🔵 Future | Potential future enhancement |

### Contradiction detection

HaroFree identifies inconsistent requirements and presents them for clarification.

Examples include:

- Three requested pages versus five named pages.
- Online payment integration alongside a request to exclude payments.
- Conflicting feature requirements.

### Ambiguity detection

The application identifies subjective and open-ended expressions such as:

- Modern
- Simple
- Professional
- Premium
- ASAP
- Very fast
- Quickly

These expressions require clarification before they become measurable commitments.

### Interactive evidence review

- Original client message preservation
- Source phrase highlighting
- Evidence-linked findings
- Requirement filtering
- Classification editing
- Side-by-side conflict review

### Editable project brief

- Structured brief generation
- Thirteen editable sections
- Confirmed project details
- To be confirmed placeholders
- Undo and redo
- Copy functionality

### Deliverables checklist

- Confirmed deliverable tracking
- Client and developer responsibilities
- Interactive task completion
- Evidence references
- Separate unresolved decisions

### Prioritised client questions

- High, medium and low priorities
- Editable clarification questions
- Question reordering
- Include and exclude controls
- Ready-to-send client message
- Copy selected questions

### Document export

- PDF
- Markdown
- Plain text
- Section selection
- Document preview

### Responsive interface

- Desktop, tablet and mobile layouts
- Light and dark themes
- Pistachio Green visual identity
- Loading, empty and error states

---

## 6. What Makes HaroFree Different?

### Hybrid AI and deterministic verification

HaroFree combines Gemini's language understanding with deterministic verification rules.

Generated findings are checked against the original request before being accepted as supported requirements.

### Evidence traceability

Users can inspect the original source behind a requirement and independently evaluate the interpretation.

### Conflict-aware scope management

Contradictory requirements are presented for clarification instead of silently choosing one interpretation.

### Local analysis fallback

Users can continue reviewing requirements when external AI services are unavailable, rate-limited or unconfigured.

### Connected editing

Changes to requirement classifications can update dependent brief content, deliverables and clarification questions.

### Privacy-conscious architecture

Local analysis is available by default. External AI processing requires explicit user approval.

---

## 7. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React |
| Programming Language | TypeScript |
| Styling | Tailwind CSS v4 |
| Routing | React Router |
| Backend | Node.js and Express.js |
| AI Model | Gemini 3.5 Flash Lite |
| AI SDK | @google/genai |
| Validation | Zod |
| Local Analysis | TypeScript rule-based engine |
| PDF Generation | pdfmake |
| Icons | Lucide React |
| Typography | Inter and JetBrains Mono |
| Build Tools | Vite and esbuild |
| Testing | Node.js Test Runner and tsx |
| UI Design | Google Stitch |
| Development | Google AI Studio |
| Deployment | Google Cloud Run |
| Version Control | GitHub |

---

## 8. System Architecture

```mermaid
flowchart TD
    A[Client Project Request] --> B[Privacy Review and Masking]
    B --> C{Analysis Mode}

    C -->|Local| D[Rule-Based Analysis]
    C -->|Gemini| E[User Approval]

    E --> F[Express API]
    F --> G[Gemini AI]
    G --> H[Evidence Verification]
    D --> I[Requirement Classification]
    H --> I

    F -->|Service Unavailable| D

    I --> J[Requirement Review Dashboard]
    J --> K[Editable Project Brief]
    J --> L[Deliverables Checklist]
    J --> M[Client Questions]

    K --> N[Document Export]
    L --> N
    M --> N
```

### Frontend architecture

React and TypeScript provide a component-based interface.

A centralised project state manages the original message, findings, user overrides, checklist, questions and document exports.

### Backend architecture

Express handles AI requests, input validation, rate limiting, temporary caching and Gemini communication.

The backend and frontend are served through the same application origin.

### AI verification architecture

Gemini generates structured findings from approved client request text.

The verification engine checks evidence quotations against the analysed message and evaluates conflicts, exclusions, negations, conditional requirements and future possibilities.

---

## 9. Evidence Verification

One of the main technical challenges is preventing unsupported AI-generated requirements from entering the project brief.

HaroFree validates extracted source quotations using exact character offsets.

```typescript
originalText.slice(start, end) === quote
```

An unsupported quotation is rejected or downgraded during verification.

Additional safeguards address:

- Negated requirements
- Future enhancements
- Conditional budgets
- Subjective design preferences
- Vague deadlines
- Responsibility ownership
- Contradictory requirements
- Invalid AI response structures

Exact quotation checks establish that wording exists in the source. Human review remains necessary to confirm that its meaning has been interpreted correctly.

---

## 10. API Documentation

### Health Check

```http
GET /api/v1/health
```

Returns service health and AI configuration information.

Example response:

```json
{
  "ok": true,
  "mode": "hybrid",
  "geminiConfigured": true,
  "model": "gemini-3.5-flash-lite"
}
```

### Analyse Project Request

```http
POST /api/v1/analyze
```

Example request:

```json
{
  "text": "Build a modern bakery website with a contact form.",
  "language": "en"
}
```

The endpoint validates approved input, performs Gemini analysis, verifies supporting evidence and returns structured findings.

### Error handling

| Status Code | Description |
|---|---|
| 400 | Invalid request |
| 429 | Rate limit or quota exceeded |
| 502 | Upstream processing failure |
| 503 | AI service unavailable or unconfigured |
| 504 | Analysis timeout |

Local analysis remains available when remote AI processing fails.

---

## 11. Installation and Local Setup

### Prerequisites

- Node.js 22.24.0 or a compatible version
- npm
- Git

### Clone the repository

```bash
git clone https://github.com/roha437/HaroFree.git
cd HaroFree
```

### Install dependencies

```bash
npm install
```

### Run the development server

```bash
npm run dev
```

Open:

http://localhost:3000

The local analysis workflow does not require a Gemini API key.

### Optional Gemini configuration

Create a local `.env` file in the project root.

```env
GEMINI_API_KEY=your_gemini_api_key_here
```

Leave `VITE_API_BASE_URL` unset when using the built-in Express backend.

Never commit real credentials to GitHub.

### Production build

```bash
npm run build
```

The production build generates the frontend distribution and bundles the TypeScript backend into server.js.

### Start production server

Linux or macOS:

```bash
NODE_ENV=production PORT=3000 npm start
```

Windows PowerShell:

```powershell
$env:NODE_ENV = "production"
$env:PORT = "3000"
npm start
```

---

## 12. Testing and Reliability

The Round 2 development verification reported 30 passing automated test cases.

| Test Suite | Test Cases |
|---|---:|
| Local requirement analysis | 16 |
| Export document model | 4 |
| Hybrid AI verification | 10 |
| Total | 30 |

### Run automated tests

```bash
npx tsx --test src/lib/analyzer.test.ts src/lib/exportModel.test.ts server/hybridAnalyzer.test.ts
```

### TypeScript validation

```bash
npm run lint
```

### Production build verification

```bash
npm run build
```

### Testing coverage

- Ambiguous requirements
- Missing project decisions
- Conflicting page counts
- Payment contradictions
- Future feature handling
- Budget constraints
- Client responsibilities
- Unsupported AI quotations
- Invalid structured responses
- API quota exhaustion
- Network failures
- Sensitive information masking
- Local fallback behaviour
- Rate limiting and caching
- Document export consistency

### Live deployment verification

A synthetic flower shop request was tested against the deployed Gemini analysis workflow.

| Result | Observed |
|---|---|
| Confirmed decisions | 3 |
| Unclear decisions | 2 |
| Missing decisions | 3 |
| Brief completeness | 38% |
| Online payment exclusion | Recognised |

These results demonstrate an individual functional test. Broader independent user testing remains an area for further evaluation.

### Reliability improvements during development

- Corrected production TypeScript module resolution.
- Implemented backend bundling with esbuild.
- Fixed development WebSocket configuration.
- Improved multiline requirement extraction.
- Improved conflicting requirement detection.
- Added graceful handling of unavailable AI services.

---

## 13. Privacy, Security and Responsible AI

HaroFree follows a human-in-the-loop approach.

### Privacy measures

- Browser-based local analysis by default
- Explicit approval before external AI processing
- Sensitive information masking
- Outgoing text preview
- No mandatory user registration
- No permanent project database
- User-controlled workspace clearing

### Backend safeguards

- Server-side API key management
- Zod schema validation
- Input size restrictions
- Rate limiting
- Request timeout handling
- Temporary in-memory response caching
- Structured error handling
- Prompt injection safeguards

The backend temporarily caches analysis results for up to two minutes of validity per entry. Approved request text is processed through Google's Gemini API when AI mode is selected.

Users should review masking results and remove confidential information before approving external processing.

### Responsible AI principles

- Preserve original client wording.
- Make uncertainty visible.
- Avoid unsupported project commitments.
- Maintain user control over generated content.
- Clearly distinguish local and AI-assisted analysis.

---

## 14. Project Structure

```text
HaroFree/
├── public/
├── server/
│   ├── geminiClient.ts
│   ├── hybridAnalyzer.ts
│   ├── hybridAnalyzer.test.ts
│   └── rateLimiter.ts
├── src/
│   ├── components/
│   ├── lib/
│   ├── pages/
│   ├── state/
│   ├── types/
│   ├── App.tsx
│   ├── main.tsx
│   └── index.css
├── server.ts
├── server.js
├── package.json
├── vite.config.ts
├── tsconfig.json
├── .env.example
└── README.md
```

---

## 15. Progress Against the Round 1 Plan

| Planned Capability | Round 2 Status |
|---|---|
| Project request input | Implemented |
| Original message preservation | Implemented |
| Requirement extraction | Implemented |
| Confirmed, unclear and missing classification | Implemented |
| Evidence highlighting | Implemented |
| Ambiguity detection | Implemented |
| Editable project brief | Implemented |
| Deliverables checklist | Implemented |
| Prioritised client questions | Implemented |
| Copy and export | Implemented |
| AI-assisted extraction | Implemented |
| Local fallback | Implemented |
| Responsive interface | Implemented |
| Public deployment | Implemented |

The backend was implemented using Node.js and Express to support a unified TypeScript application and simplify deployment.

---

## 16. Three Proposed Round 3 Improvements

### 1. Decision Dependency Mapping

Identify which unresolved decisions affect other project requirements.

For example, an unresolved payment integration decision could affect checkout development, testing and delivery estimates.

**Expected impact:** Help teams prioritise decisions that block multiple deliverables.

### 2. Client Response Validation

Allow users to paste client replies and compare them with outstanding clarification questions.

The system would identify answered, partially answered and unresolved questions. Users would approve proposed brief updates.

**Expected impact:** Reduce repetitive manual requirement updates.

### 3. Approved Scope Change Comparison

Compare an approved project brief with subsequent client requests.

Identify added, modified and removed requirements while preserving the original approved scope.

**Expected impact:** Improve scope change visibility and reduce misunderstandings during project delivery.

These three improvements are proposed for Round 3 and are not presented as completed Round 2 features.

---

## 17. Known Limitations

- Local analysis currently focuses primarily on English-language requests.
- Complex or unusual wording may require manual correction.
- Gemini availability depends on external service availability and API quotas.
- Project drafts are held in browser memory and may be lost after refreshing.
- Sensitive information masking may not identify every confidential detail.
- Formal accessibility certification and large-scale user testing remain pending.

---

## 18. Future Scope

- Multilingual requirement analysis
- Client approval workflows
- Project brief version history
- Industry-specific requirement templates
- Optional collaborative workspaces
- Advanced scope change tracking
- Optional project management integrations

---

## 19. Team and Contributions

### Team Lighting star

| Team Member | Role | Contribution |
|---|---|---|
| P Roshan Teja | Researcher and Developer | Joint research and application development |
| K Mokshitha | Researcher and Developer | Joint research and application development |

Both team members share research and development responsibilities equally.

---

## 20. AI Assistance and Third-Party Disclosure

The following tools and technologies assisted the development process.

| Tool | Purpose |
|---|---|
| ChatGPT | Planning, technical guidance, prompts, documentation and functional checks |
| Google Stitch | UI design, design system and responsive screen references |
| Google AI Studio | AI-assisted frontend and backend implementation, testing and debugging |
| Google Gemini | Runtime requirement extraction and semantic analysis |
| Google Cloud Run | Application hosting |
| GitHub | Source code management and version control |

The application uses an AI Studio starter template and open-source libraries listed in package.json.

AI-assisted generated components include frontend implementation, backend implementation, analysis logic, test cases and deployment configuration.

The interface was developed using the supplied Stitch design references. The missing mobile analysis workspace was adapted from the available design layouts.

No custom machine learning model was trained for this release.

---

## 21. Expected Impact

HaroFree aims to help freelancers and small teams:

- Identify missing requirements earlier.
- Reduce avoidable revisions.
- Improve client communication.
- Prevent accidental scope commitments.
- Prepare structured project documentation.
- Make project expectations easier to review.

These outcomes are expected benefits and require further real-world validation.

---

## Project Links

- [Live Application](https://harofree-129334971845.asia-east1.run.app/)
- [GitHub Repository](https://github.com/roha437/HaroFree)
- [Analysis Workspace](https://harofree-129334971845.asia-east1.run.app/#/workspace)

---

**HaroFree — Clarity before creation.**

Developed by Team Lighting star for CodeWarriors India 2026.
