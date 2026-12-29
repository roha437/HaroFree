# HaroFree V3

### Clarity before creation.

[Live Website](https://harofree.ai.studio/) · [Try Workspace](https://harofree.ai.studio/#/workspace) · [Backup Deployment](https://harofree-129334971845.asia-east1.run.app/)

HaroFree is an AI-assisted project brief review platform that converts vague, incomplete and contradictory client requests into structured, editable and evidence-backed project briefs.

It helps freelancers, developers, designers and small teams understand client expectations, identify missing decisions, prevent scope creep and manage changing requirements before development begins.

**No signup required. No API key required for local analysis.**

---

## 🏆 Hackathon Information

| Category | Details |
|---|---|
| Event | CodeWarriors India 2026 |
| Organiser | We Code Coders |
| Team Name | Lighting star |
| Project Name | HaroFree |
| Problem Statement | BriefReady – Project Brief Review |
| Submission | Round 3 – The Final Round |
| Version | V3 |
| Deployment | Google Cloud Run |
| Automated Tests | 152 Passed |

---

## 1. Problem Statement

Freelancers and development teams frequently receive incomplete, ambiguous and contradictory project requirements through emails, conversations and messaging applications.

A typical client request might look like this:

> I need a modern five-page website with online payments. My budget is ₹30,000. I need it ASAP. We might add a mobile application later. I don't want online payments for now.

This creates several challenges:

- Unclear project requirements.
- Contradictory instructions.
- Missing responsibilities.
- Undefined acceptance criteria.
- Ambiguous budgets and deadlines.
- Uncontrolled scope changes.
- Repeated client communication.
- Rework and delivery disputes.

These problems can increase development costs, delay delivery and create misunderstandings between clients and service providers.

---

## 2. Our Solution

HaroFree provides an evidence-backed workflow that helps users transform unstructured client communication into actionable project decisions.

It combines deterministic local analysis, optional Gemini AI analysis, evidence verification and human approval.

The platform helps users answer six important questions.

- What exactly has the client requested?
- What information is missing?
- Which requirements contradict each other?
- Who is responsible for each deliverable?
- Which decisions are blocking progress?
- What has changed since the original scope was approved?

Every important decision remains reviewable and editable by the user.

---

## 3. Three Round 2 Commitments Delivered

All three improvements committed during Round 2 have been implemented in Round 3.

### 3.1 Decision Dependency Mapping

Identifies relationships between unresolved decisions and affected deliverables.

**Capabilities**

- Dependency mapping between requirements and deliverables.
- Identification of blocked tasks.
- Decision impact analysis.
- Dependency-based question prioritisation.
- Manual question ordering.
- Automatic updates when requirements change.
- Consistent question ordering across previews, clipboard and exports.

**Example**

If online payment requirements are unresolved, payment-related deliverables remain blocked until the decision is clarified.

[View Dependency Engine](src/lib/dependencyEngine.ts)

### 3.2 Client Response Validation

Allows users to paste client replies and compare them against outstanding clarification questions.

**Capabilities**

- Answered question detection.
- Partially answered question detection.
- Unanswered question identification.
- Conflicting reply detection.
- Unclear response identification.
- Before-and-after requirement comparison.
- Exact reply evidence highlighting.
- Individual approval and rejection.
- Guarded bulk approval.
- Duplicate reply detection.
- Reply history.
- Potential new scope identification.
- Undo and redo support.

Client responses require human approval before they modify the working project requirements.

[View Reply Analysis Engine](src/lib/replyAnalyzer.ts)

### 3.3 Approved Scope Change Comparison

Allows users to freeze an approved project scope and compare future client requests against it.

**Capabilities**

- Approved scope baseline creation.
- Immutable version snapshots.
- Added requirement detection.
- Modified requirement detection.
- Removed requirement detection.
- Unchanged requirement identification.
- Future and conditional scope detection.
- Exclusion reversal detection.
- Dependency-based impact analysis.
- Change acceptance and rejection.
- Working revision management.
- Version history and comparison.
- Previous version restoration as a new version.
- Scope change report export.

An existing requirement remains in the baseline when a new client message simply omits it.

[View Scope Comparison Engine](src/lib/scopeComparison.ts)

---

## 4. Complete Feature List

### Intelligent Requirement Analysis

- Local deterministic analysis.
- Optional Gemini AI analysis.
- Evidence-backed requirement extraction.
- Ambiguity detection.
- Contradiction detection.
- Missing decision identification.
- Budget extraction.
- Timeline extraction.
- Responsibility identification.
- Conditional requirement detection.
- Future scope classification.
- Explicit exclusion detection.
- Payment provider deduplication.
- Project brief completeness calculation.

### Requirements and Evidence

- Editable requirements.
- Exact source text highlighting.
- Requirement status filtering.
- Side-by-side contradiction review.
- Evidence traceability.
- Human-controlled conflict resolution.
- Undo and redo functionality.

### Project Brief

- Structured editable project brief.
- Confirmed deliverables.
- Client and developer responsibilities.
- Unassigned responsibility identification.
- Project exclusions.
- Future requirements.
- Outstanding decisions.
- Acceptance criteria.
- Budget and timeline information.

### Deliverables Checklist

- Automatically generated tasks.
- Task completion tracking.
- Responsibility-based filtering.
- Blocked deliverable identification.
- Dependency-aware task updates.
- Separation of future and active requirements.

### Client Communication

- Prioritised clarification questions.
- Editable client-ready messages.
- Question selection and reordering.
- Dependency impact sorting.
- Clipboard support.
- Client response validation.
- Reply history.

### Scope Management

- Approved scope freezing.
- Change request comparison.
- Impact analysis.
- Version history.
- Immutable approved versions.
- Scope revision approval.
- Scope change reports.

### Export Options

- PDF export.
- Markdown export.
- Plain text export.
- Clipboard copy.
- Printable project briefs.
- Draft and approved report labelling.
- Indian Rupee symbol support.
- Confidential source text excluded by default.

### Privacy and Reliability

- Local-first analysis.
- Optional AI consent workflow.
- Sensitive information masking.
- Server-side API key management.
- Rate limiting.
- Request deduplication.
- Timeout handling.
- Local fallback when Gemini is unavailable.
- Opt-in local draft recovery.
- Unsaved changes warning.
- Duplicate action protection.
- Stale response protection.

### User Experience

- Pistachio Green design system.
- Light and dark themes.
- Responsive desktop, tablet and mobile layouts.
- Mobile bottom navigation.
- Built-in example requests.
- Empty states and contextual guidance.
- Confirmation dialogs.
- Keyboard interaction support.
- No mandatory authentication.

---

## 5. Try HaroFree

[Launch HaroFree](https://harofree.ai.studio/)

### Step 1 — Analyse a request

Select **Analyse a Request**, keep **Local Analysis** enabled and paste the following example.

```text
Build a modern website quickly.
```

The expected analysis includes:

- 1 confirmed decision.
- 2 unclear decisions.
- 6 missing decisions.
- 11% brief completeness.

The completeness score represents confirmed project decisions. It is independent of task progress and AI accuracy.

### Step 2 — Review dependencies

Open Dependencies and inspect how unresolved decisions affect potential deliverables.

### Step 3 — Generate clarification questions

Open Client Questions, review the generated questions and copy the client-ready message.

### Step 4 — Validate a client reply

Open Client Replies and paste:

```text
I will provide all content and photos.
The budget is ₹30,000.
```

Inspect the quoted evidence and approve or reject each proposed update.

### Step 5 — Freeze the approved scope

Open Scope Changes and approve Version 1.

Resolve blocking contradictions and acknowledge outstanding decisions when required.

### Step 6 — Compare a new change request

Paste:

```text
Add a chatbot now and a mobile app later.
```

The chatbot should appear as a proposed addition, while the mobile application remains future scope.

### Step 7 — Approve and export

Review the changes, apply accepted items to the working revision and approve Version 2.

Compare both versions and export the project brief or scope change report.

### Step 8 — Recover your project

Choose **Save locally**, refresh the browser and restore the saved draft.

Clear the saved project when using a shared device.

---

## 6. Technical Architecture

HaroFree follows a local-first hybrid architecture with optional server-side AI processing.

```mermaid
flowchart TD
    A[Client Request] --> B[React Application]
    B --> C[Input Validation]
    C --> D[Local Analysis Engine]
    C --> E[Optional AI Consent]
    E --> F[Privacy Masking]
    F --> G[Express Backend]
    G --> H[Google Gemini API]
    H --> I[Evidence Verification]
    D --> J[Project State]
    I --> J
    J --> K[Requirements and Dependencies]
    J --> L[Client Response Validation]
    J --> M[Scope Change Comparison]
    J --> N[Project Brief and Checklist]
    N --> O[PDF Markdown and Text Export]
    J --> P[Optional IndexedDB Recovery]
```

### Frontend

React and TypeScript provide the interactive application interface.

The shared project store manages requirements, questions, deliverables, replies, approved versions and working revisions.

### Backend

The Express backend manages Gemini API communication, payload validation, rate limiting, caching, timeouts and response verification.

### Local Analysis Engine

The deterministic engine handles requirement extraction, intent classification, negation, monetary interpretation, contradictions and missing decisions.

### AI Verification Engine

Gemini extracts structured findings from approved client messages.

The verification layer checks returned evidence against the analysed source text before merging verified findings with local analysis.

Matching source evidence confirms that the quoted words exist. Human review remains responsible for interpreting their meaning.

### Local Persistence

Optional IndexedDB storage allows users to save and restore drafts on the same browser and device.

No central project database or mandatory user account is required.

---

## 7. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React |
| Programming Language | TypeScript |
| Styling | Tailwind CSS v4 |
| Routing | React Router |
| Backend | Node.js and Express |
| AI Model | Gemini 3.5 Flash Lite |
| AI SDK | @google/genai |
| Validation | Zod |
| Build Tools | Vite and esbuild |
| PDF Generation | pdfmake |
| Local Storage | IndexedDB |
| Icons | Lucide React |
| Typography | Inter and JetBrains Mono |
| Automated Testing | Node.js Test Runner and tsx |
| Browser Testing | Playwright and Chromium |
| Deployment | Google Cloud Run |
| Development Environment | Google AI Studio |
| Version Control | Git and GitHub |

---

## 8. Installation and Local Setup

### Prerequisites

- Git
- Node.js 22.24.0
- npm 11.21.3

The clean installation and production build were verified using the above Node.js and npm versions.

### Clone the repository

```bash
git clone https://github.com/roha437/HaroFree.git
cd HaroFree
```

### Install dependencies

```bash
npm ci
```

### Start the development server

```bash
npm run dev
```

Open:

http://localhost:3000

The complete local analysis workflow works without an API key, database or login.

If port 3000 is occupied, stop the existing process or configure another available PORT.

---

## 9. Optional Gemini AI Configuration

Create a private `.env` file in the project root.

```env
GEMINI_API_KEY=your_gemini_api_key_here
```

Restart the development server.

```bash
npm run dev
```

Check the backend health endpoint.

http://localhost:3000/api/v1/health

Leave `VITE_API_BASE_URL` unset when using the built-in same-origin backend.

### Important Security Guidelines

- Never commit your actual API key.
- Keep Gemini credentials on the server.
- Never expose credentials through VITE-prefixed variables.
- Review masked outgoing text before approving AI analysis.
- Use synthetic or authorised client data for testing.

If Gemini quota is exhausted or the service becomes unavailable, users can continue using Local Analysis.

---

## 10. API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/v1/health` | Backend health and configuration status |
| POST | `/api/v1/analyze` | Analyse client requirements |
| POST | `/api/v1/analyze-reply` | Validate client responses |
| POST | `/api/v1/compare-scope` | Compare changes against approved scope |

### Backend Safeguards

- Zod request and response validation.
- Maximum input length of 8,000 characters.
- Request body size limits.
- Per-IP rate limiting.
- Short-lived response caching.
- In-flight request deduplication.
- 35-second request timeout.
- Prompt injection filtering.
- Exact source evidence verification.
- Safe error responses.
- Local fallback availability.

[View Backend Implementation](server.ts)

---

## 11. Project Structure

```text
HaroFree/
├── public/
├── server/
│   ├── geminiClient.ts
│   ├── hybridAnalyzer.ts
│   ├── hybridReplyAnalyzer.ts
│   ├── hybridScopeAnalyzer.ts
│   └── rateLimiter.ts
├── src/
│   ├── components/
│   ├── lib/
│   │   ├── analyzer.ts
│   │   ├── semantics.ts
│   │   ├── dependencyEngine.ts
│   │   ├── replyAnalyzer.ts
│   │   ├── scopeComparison.ts
│   │   ├── localPersistence.ts
│   │   ├── exportModel.ts
│   │   ├── pdfExporter.ts
│   │   └── apiClient.ts
│   ├── pages/
│   ├── state/
│   ├── types/
│   ├── App.tsx
│   └── main.tsx
├── server.ts
├── package.json
├── package-lock.json
├── tsconfig.json
├── vite.config.ts
└── README.md
```

---

## 12. Testing and Verification

### Final Automated Test Results

| Verification | Result |
|---|---|
| Automated tests | 152/152 Passed |
| Failed tests | 0 |
| TypeScript validation | Passed |
| Fresh npm installation | Passed |
| Production build | Passed |
| Backend health check | Passed |
| Gemini API integration | Passed |
| Browser walkthrough | Passed |
| PDF download | Passed |
| Local draft recovery | Passed |
| Responsive layout checks | Passed |
| Light and dark theme checks | Passed |

The automated test count represents passing test cases and does not establish a percentage of AI extraction accuracy.

### Testing Coverage

- Requirement extraction.
- Contradiction detection.
- Missing decision identification.
- Negation and exclusion handling.
- Conditional budget interpretation.
- Future scope classification.
- Responsibility assignment.
- Dependency mapping.
- Client response validation.
- Approved baseline immutability.
- Scope change comparison.
- Duplicate payment detection.
- Evidence verification.
- Invalid inputs.
- Empty inputs.
- Maximum-length inputs.
- Unicode and emoji handling.
- Malformed API responses.
- API quota exhaustion.
- Network failure handling.
- Missing API key recovery.
- PDF and text export.
- Corrupted draft recovery.

### Tested Project Categories

- Bakery websites.
- Clothing e-commerce stores.
- Restaurant booking platforms.
- Mobile applications.
- Portfolio websites.
- Graphic design projects.
- Extremely vague requests.
- Contradictory requests.

### Responsive Testing

Browser checks covered the following viewport sizes during development.

| Device Category | Resolution |
|---|---|
| Small mobile | 320 × 720 |
| Mobile | 375 × 812 |
| Mobile | 390 × 844 |
| Tablet | 768 × 1024 |
| Tablet landscape | 1024 × 768 |
| Desktop | 1440 × 900 |

A fresh public browser session also reached all three Round 3 workflows and downloaded a PDF.

Five screens were checked at 390px width during final release verification.

All three Gemini analysis POST endpoints returned HTTP 200 during release checks using synthetic inputs.

### Run Automated Tests

```bash
npm test
```

### Run TypeScript Validation

```bash
npm run lint
```

### Create Production Build

```bash
npm run build
```

If the tsx launcher cannot open an IPC pipe in a restricted Linux environment, use:

```bash
node --import tsx --test src/lib/*.test.ts server/*.test.ts
```

### Selected Regression Test Files

- [Semantic Accuracy Tests](src/lib/phase4a.test.ts)
- [Reliability and Export Tests](src/lib/phase4b.test.ts)
- [Ownership Accuracy Tests](src/lib/phase5.test.ts)
- [Problem Statement Regression Tests](src/lib/phase5b.test.ts)

**Final verification date:** 29 December 2026.

[Tested Source Revision](https://github.com/roha437/HaroFree/commit/3116490bb6fcdc7ab59d74925c1986425dac0cd1)

---

## 13. Production Deployment

The application is deployed using Google Cloud Run through Google AI Studio.

### Build

```bash
npm run build
```

### Start Production Server on Linux or macOS

```bash
NODE_ENV=production npm start
```

### Start Production Server on Windows PowerShell

```powershell
$env:NODE_ENV = "production"
npm start
```

The production build generates the frontend `dist/` directory and bundled backend `server.js`.

Express serves the frontend and API together using the configured PORT environment variable, defaulting to port 3000.

### Public Deployment

- [Primary Website](https://harofree.ai.studio/)
- [Backup Website](https://harofree-129334971845.asia-east1.run.app/)
- [Backend Health](https://harofree.ai.studio/api/v1/health)

---

## 14. Improvements After Round 2

| Area | Round 2 | Round 3 |
|---|---|---|
| Requirement analysis | Local and Gemini analysis | Improved semantic interpretation |
| Dependency mapping | Not available | Implemented |
| Client reply validation | Not available | Implemented |
| Approved scope comparison | Not available | Implemented |
| Version history | Not available | Implemented |
| Draft recovery | Session-based | Optional IndexedDB recovery |
| Ownership detection | Basic classification | Explicit evidence-based ownership |
| Budget interpretation | Basic extraction | Conditional and role-aware extraction |
| Future scope | Basic classification | Improved temporal intent detection |
| Exports | Project brief exports | Brief and scope change reports |
| Failure recovery | Basic fallback | Improved quota, network and timeout handling |
| Automated tests | 30 | 152 |
| Installation | Standard dependency installation | Clean npm ci verification |

---

## 15. Real-World Reliability Examples

| Client Statement | Expected Behaviour |
|---|---|
| Do not add an admin dashboard. | Excluded from active scope |
| Add a chatbot now. | Proposed active addition |
| Add a mobile application later. | Future scope |
| Add online payments but do not allow online payments. | Contradiction requiring clarification |
| Integrate Razorpay online payments now. | Single provider-specific payment requirement |
| Increase the budget to ₹40,000 and add a chatbot only if it costs less than ₹5,000. | Budget remains ₹40,000 and chatbot remains conditional |
| I will provide product images. | Client responsibility |
| Product gallery required. | Unassigned ownership until confirmed |
| Remove the product gallery. | Proposed removal when present in the baseline |
| Make the website professional and very fast. | Subjective requirements requiring clarification |

---

## 16. Privacy and Data Handling

HaroFree follows a local-first approach.

- Local analysis runs inside the browser.
- No mandatory account is required.
- Project recovery is optional.
- Saved drafts remain in the current browser through IndexedDB.
- Gemini analysis requires explicit approval.
- Sensitive information masking is available before transmission.
- API credentials remain server-side.
- Raw change request text is excluded from exports by default.
- Users can clear locally saved projects.

When Gemini mode is selected, approved text and relevant project context are transmitted to the backend and Google.

The server uses short-lived in-memory caching for up to two minutes per instance. Cached results may contain quoted source text.

Automated masking can miss sensitive information. Users should review outgoing content and avoid submitting confidential information without permission.

---

## 17. Known Limitations

- Local analysis primarily supports English-language requirements.
- Unusual sentence structures may require manual correction.
- Gemini availability depends on API quota and service availability.
- Hybrid analysis can occasionally produce overlapping proposals.
- Evidence verification confirms matching text but cannot guarantee correct interpretation.
- Local recovery is limited to the current browser and device.
- Approved scope snapshots do not constitute legally binding digital signatures.
- Automated pricing and development timeline estimation are outside the current scope.
- Server rate limits and caches are maintained per running instance.
- Formal accessibility certification and full physical-device testing have not been completed.

Human approval remains an essential part of the workflow.

---

## 18. Product Roadmap

### Short-Term Improvements

- Expand semantic regression coverage.
- Improve handling of complex client conversations.
- Consolidate overlapping AI proposals.
- Improve mixed currency and deadline interpretation.
- Expand accessibility testing.
- Conduct physical mobile device testing.

### Medium-Term Development

- Conduct usability studies with freelancers and agencies.
- Measure requirement correction rates.
- Introduce multilingual requirement analysis.
- Improve support for industry-specific project briefs.
- Explore optional collaboration features with explicit permissions.

### Long-Term Vision

- Client and freelancer shared review workspaces.
- Project management platform integrations.
- Permission-controlled cloud synchronisation.
- Advanced requirement analytics.
- Configurable business workflows.
- Extended approval and audit history.

Future development will preserve the local-first workflow, evidence traceability and human-controlled decision process.

---

## 19. Expected Impact

HaroFree is designed to help users:

- Reduce misunderstandings before development.
- Identify incomplete project requirements earlier.
- Prevent unapproved scope expansion.
- Improve client communication.
- Maintain a clear record of approved decisions.
- Reduce avoidable revisions.
- Create professional project documentation.
- Improve transparency between clients and development teams.

These are intended product benefits. Formal impact measurements will require future user studies.

---

## 20. Team Members

**Team Name — Lighting star**

| Team Member | Contribution |
|---|---|
| P Roshan Teja | Research and Application Development |
| K Mokshitha | Research and Application Development |

Both team members contributed equally to project research and application development.

---

## 21. AI Usage and Disclosure

HaroFree was developed with AI-assisted development tools.

| Tool | Purpose |
|---|---|
| Google Stitch | UI design references and interface planning |
| Google AI Studio | Application development and deployment |
| Gemini | Implementation, debugging, testing and runtime analysis |
| ChatGPT and Codex | Planning, prompt engineering, review, verification and documentation |
| NotebookLM | Research organisation and problem understanding |

AI assistance was used across frontend development, backend integration, requirement analysis, automated testing, debugging and deployment configuration.

The project uses Google AI Studio starter code and third-party open-source dependencies.

No custom AI model was trained.

Runtime analysis uses user-provided messages and built-in example requests.

Third-party dependencies retain their respective licences.

---

## 22. Project Links

- [Live Application](https://harofree.ai.studio/)
- [GitHub Repository](https://github.com/roha437/HaroFree)
- [Try Analysis Workspace](https://harofree.ai.studio/#/workspace)
- [Backup Deployment](https://harofree-129334971845.asia-east1.run.app/)

---

<div align="center">

## HaroFree

### Clarity before creation.

**Turning vague client requests into clear, evidence-backed project decisions.**

Developed by Team Lighting star

CodeWarriors India 2026 • We Code Coders • Final Round

</div>
