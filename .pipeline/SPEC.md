# SPEC.md — complex-test
**Product:** AI-Powered URL Content Analyser
**Version:** 1.0
**Author:** PM Agent
**Date:** 2026-03-27
**Project:** Apextech-sys/complex-test

---

## 1. Product Overview

The **URL Content Analyser** is a web application that lets users submit any publicly accessible URL and receive a comprehensive AI-generated analysis of its content — instantly and without leaving the browser. The app fetches the page server-side (eliminating CORS constraints), pipes the raw text through Claude, and streams a natural-language summary along with key insights directly to the user's screen as tokens arrive. The result is a fast, interactive experience where users can begin reading the AI output within seconds of submitting a URL.

Beyond the real-time summary, every submission triggers a background deep-analysis workflow that enriches the result with structured metadata: content categories (e.g. technology, business, science), sentiment classification with a confidence score, and a full entity extraction listing the people, companies, and technologies mentioned in the content. This background pipeline runs asynchronously using Vercel Workflows with full idempotency, meaning the UI never blocks — users can navigate away and return to a completed analysis at any time. All submissions, summaries, deep-analysis results, workflow states, and AI usage metrics are persisted to a Supabase PostgreSQL database.

The application also surfaces a **dashboard** of past submissions on the home page, showing title, URL, status, categories, and the submission date for every previously analysed URL. A category filter lets users narrow the list to a specific topic domain. A dedicated detail page (`/submission/[id]`) presents the full structured results for any historical analysis, making it easy to revisit and share specific findings. The product has no authentication layer and is intended as a pipeline integration test for the AI analysis infrastructure.

---

## 2. User Stories & Acceptance Criteria

---

### US-1: Submit a URL for analysis

**As a** user,
**I want to** paste a URL into an input field and click a button to submit it,
**so that** I can get an AI-generated analysis of that page's content.

#### Acceptance Criteria

| ID | Criteria |
|----|----------|
| AC-1.1 | The home page (`/`) renders an input field with placeholder text "Enter a URL to analyse…" and an "Analyse" button. |
| AC-1.2 | The Analyse button is disabled when the input field is empty or contains only whitespace. |
| AC-1.3 | If the user submits a string that is not a valid URL (does not start with `http://` or `https://`), the form displays an inline validation message: "Please enter a valid URL starting with http:// or https://" before any network request is made. |
| AC-1.4 | On valid submission, a POST request is made to `POST /api/analyse` with body `{ "url": "<submitted_url>" }`. |
| AC-1.5 | On submission, a new row is inserted into the `submissions` table with `status = 'pending'` and the submitted URL, and the returned `submission_id` is used for subsequent status tracking. |
| AC-1.6 | The Analyse button displays a loading/spinner state and is disabled from the moment of submission until the streaming response is complete or errors out. |
| AC-1.7 | Pressing the Enter key while the input is focused submits the form, identical to clicking the Analyse button. |

---

### US-2: See page content being fetched (loading state)

**As a** user,
**I want to** see a visual indication that the app is fetching the target URL's content,
**so that** I know the system is working and haven't been left waiting silently.

#### Acceptance Criteria

| ID | Criteria |
|----|----------|
| AC-2.1 | Immediately after submission, a loading state is shown in the results area with the label "Fetching page content…" before any streaming output appears. |
| AC-2.2 | The submission's `status` in the `submissions` table transitions from `'pending'` to `'fetching'` when the server-side fetch begins. |
| AC-2.3 | A skeleton/placeholder element or spinner is displayed in the streaming results area during the fetch phase. |
| AC-2.4 | The loading indicator disappears once streaming AI output begins or an error state is displayed. |
| AC-2.5 | If the fetch phase takes longer than 15 seconds with no response, the loading state updates to show "This is taking longer than expected…" rather than showing a blank screen. |

---

### US-3: Watch streaming AI summary appear in real time

**As a** user,
**I want to** see the AI summary text appear word-by-word as it is generated,
**so that** I can start reading the analysis immediately without waiting for the full response.

#### Acceptance Criteria

| ID | Criteria |
|----|----------|
| AC-3.1 | The streaming results area begins rendering text tokens from Claude within 3 seconds of the page fetch completing (on a standard broadband connection). |
| AC-3.2 | Text tokens appear progressively (character-by-character or chunk-by-chunk) rather than all at once when the full response is ready. |
| AC-3.3 | The streaming response uses the Vercel AI SDK `streamText` with model `claude-sonnet-4-5` via `@ai-sdk/anthropic`. |
| AC-3.4 | Once streaming completes, the full summary text is saved to the `ai_summaries.summary` column for the corresponding `submission_id`. |
| AC-3.5 | A completed streaming session records AI token usage (prompt tokens, completion tokens, total tokens, latency in ms) to the `ai_usage_log` table with `endpoint = '/api/analyse'`. |
| AC-3.6 | The summary section is visually distinct from the key insights section (e.g. different heading, border, or background). |

---

### US-4: See key insights extracted from the content

**As a** user,
**I want to** see a structured list of key insights after the streaming summary completes,
**so that** I can quickly grasp the most important points without reading the full summary.

#### Acceptance Criteria

| ID | Criteria |
|----|----------|
| AC-4.1 | After the streaming summary finishes, a "Key Insights" section appears below the summary text. |
| AC-4.2 | Key insights are rendered as a bulleted or numbered list, with each insight on its own line. |
| AC-4.3 | A minimum of 3 and a maximum of 7 insights are shown per submission. |
| AC-4.4 | Insights are extracted by the same `/api/analyse` Claude call and stored in `ai_summaries.key_insights` as a `text[]` array. |
| AC-4.5 | If `key_insights` is empty or null (e.g. content too short for meaningful extraction), a message "No key insights could be extracted." is shown rather than an empty list. |
| AC-4.6 | The key insights section is only displayed after streaming of the summary is fully complete — it does not appear mid-stream. |

---

### US-5: View deep analysis results (categories, sentiment, entities)

**As a** user,
**I want to** see enriched structured metadata about the content — categories, sentiment, and named entities,
**so that** I can quickly classify and contextualise what the content is about.

#### Acceptance Criteria

| ID | Criteria |
|----|----------|
| AC-5.1 | A "Deep Analysis" card is displayed on the page after the background workflow completes, showing: one or more category badges, a sentiment badge with confidence percentage, and three entity lists (People, Companies, Technologies). |
| AC-5.2 | Category badges render the values stored in `deep_analysis.categories[]` (e.g. "Technology", "Business"). Each category is styled as a distinct pill/chip element. |
| AC-5.3 | The sentiment badge displays the value from `deep_analysis.sentiment` (positive / negative / neutral / mixed) and is colour-coded: positive=green, negative=red, neutral=grey, mixed=yellow. |
| AC-5.4 | Sentiment confidence is displayed as a percentage (e.g. "87%") derived from `deep_analysis.sentiment_confidence` (a `numeric(3,2)` multiplied by 100). |
| AC-5.5 | Entity lists render the arrays from `deep_analysis.entities` JSONB field: `people`, `companies`, `technologies`. Each list shows its label (e.g. "People") and the corresponding items. If a list is empty, it shows "None identified". |
| AC-5.6 | If the deep analysis workflow has not yet completed, the Deep Analysis card shows a "Deep analysis in progress…" skeleton placeholder rather than being absent entirely. |
| AC-5.7 | If the deep analysis workflow errors, the card shows "Deep analysis unavailable" with the error message from `workflow_runs.error`. |

---

### US-6: See analysis status progression (pending → fetching → analysing → complete)

**As a** user,
**I want to** see the current status of my submission update in real time as it moves through each processing stage,
**so that** I understand where in the pipeline my analysis is at any given moment.

#### Acceptance Criteria

| ID | Criteria |
|----|----------|
| AC-6.1 | A status indicator is displayed on the submission page/results area, showing the current `submissions.status` value. |
| AC-6.2 | The status transitions through the following sequence in order: `pending` → `fetching` → `analysing` → `complete`. No status may appear out of order in normal (non-error) operation. |
| AC-6.3 | Each status value maps to a human-readable label in the UI: `pending`="Queued", `fetching`="Fetching Content", `analysing`="Analysing with AI", `complete`="Complete", `error`="Failed". |
| AC-6.4 | Status transitions are reflected in the UI within 2 seconds of the database update. |
| AC-6.5 | When status reaches `complete`, a success visual treatment is applied to the status indicator (e.g. green checkmark). |
| AC-6.6 | The `workflow_runs` table accurately reflects the internal step progression (`started` → `fetching` → `analysing` → `categorising` → `extracting` → `complete`). |

---

### US-7: Browse past submissions in a dashboard

**As a** user,
**I want to** see a list of all previously submitted URLs and their analysis results,
**so that** I can revisit past analyses without re-submitting URLs.

#### Acceptance Criteria

| ID | Criteria |
|----|----------|
| AC-7.1 | The home page (`/`) displays a "Past Analyses" section below the URL input form showing all submissions from the `submissions` table, ordered by `created_at DESC`. |
| AC-7.2 | Each dashboard card displays: the page title (`submissions.title`), the URL (truncated to 60 chars with ellipsis), the current status badge, the category chips (from `deep_analysis.categories`), and the submission date formatted as "DD MMM YYYY". |
| AC-7.3 | Clicking a dashboard card navigates the user to `/submission/[id]` for that submission. |
| AC-7.4 | If there are no past submissions, the dashboard area displays "No analyses yet. Enter a URL above to get started." |
| AC-7.5 | The dashboard renders a maximum of 20 submissions per page. A "Load more" or pagination control is shown if more than 20 submissions exist. |
| AC-7.6 | The `GET /api/submissions` endpoint returns the required fields in a single response (no N+1 queries — submissions must be joined to `deep_analysis`). |

---

### US-8: Filter past submissions by category

**As a** user,
**I want to** filter the dashboard to show only submissions belonging to a specific category,
**so that** I can quickly find analyses on a particular topic.

#### Acceptance Criteria

| ID | Criteria |
|----|----------|
| AC-8.1 | A filter bar is displayed above the dashboard list containing a "Category" dropdown or chip group populated with all distinct category values present in `deep_analysis.categories`. |
| AC-8.2 | Selecting a category from the filter updates the dashboard to show only submissions whose `deep_analysis.categories` array contains that category. |
| AC-8.3 | The active filter is visually highlighted (e.g. selected chip is filled/bold). |
| AC-8.4 | An "All" / "Clear filter" option resets the category filter and shows all submissions. |
| AC-8.5 | When a category filter is active, the URL query string updates to `?category=<value>` so filtered views can be bookmarked and shared. |
| AC-8.6 | If no submissions match the selected category, the empty state "No analyses found for this category." is shown. |
| AC-8.7 | The `GET /api/submissions?category=<value>` endpoint filters server-side using a SQL array-contains query (`'value' = ANY(deep_analysis.categories)`). |

---

### US-9: View detailed analysis for a specific submission

**As a** user,
**I want to** open a dedicated page for a single submission showing all analysis results in full,
**so that** I can read the complete summary, all insights, and all deep analysis data without truncation.

#### Acceptance Criteria

| ID | Criteria |
|----|----------|
| AC-9.1 | Navigating to `/submission/[id]` renders the full detail page for that submission without requiring a page reload of the home page. |
| AC-9.2 | The detail page title renders `submissions.title` as the `<h1>` heading (or the URL if title is null). |
| AC-9.3 | The full `ai_summaries.summary` text is shown untruncated. |
| AC-9.4 | The full `ai_summaries.key_insights` array is shown as a complete bulleted list (no truncation). |
| AC-9.5 | The Deep Analysis card shows all categories, the sentiment with confidence, and all three entity lists in full. |
| AC-9.6 | The detail page includes a breadcrumb or "← Back to Dashboard" link that returns the user to `/`. |
| AC-9.7 | `GET /api/submissions/[id]` returns a 404 with `{ "error": "Submission not found" }` for a non-existent ID, and the detail page renders a "Submission not found" message. |

---

### US-10: See error states when URL fetch or analysis fails

**As a** user,
**I want to** see clear, actionable error messages when the app cannot fetch a URL or when AI analysis fails,
**so that** I understand what went wrong and what I can do next.

#### Acceptance Criteria

| ID | Criteria |
|----|----------|
| AC-10.1 | If the server-side fetch returns a non-2xx HTTP status, the submission `status` is set to `'error'`, `error_message` is set to "Failed to fetch URL: HTTP <status_code>", and the UI displays this message in the results area. |
| AC-10.2 | If the target URL is unreachable (DNS failure, connection timeout), the submission `status` is set to `'error'` with `error_message = "URL unreachable: <reason>"` and a user-friendly message is shown. |
| AC-10.3 | If the Claude API returns an error during streaming, the stream is terminated gracefully, the partial summary (if any) is saved, `status` is set to `'error'`, and the UI shows "AI analysis failed. Please try again." |
| AC-10.4 | If the Vercel Workflow for deep analysis fails, `workflow_runs.status` is set to `'error'`, `workflow_runs.error` captures the reason, and the Deep Analysis card on both the home and detail pages shows "Deep analysis unavailable" with the reason. |
| AC-10.5 | Error states on the dashboard card are visually distinct (e.g. red border, error icon) from in-progress or completed cards. |
| AC-10.6 | A "Try again" or "Re-analyse" button is shown in the error state so the user can resubmit the same URL without clearing the input. |

---

## 3. UI Description

### 3.1 URL Input Form

**Location:** Top of the home page (`/`), above the dashboard.

**Elements:**
- **Page heading:** "URL Content Analyser" (h1)
- **Sub-heading:** "Paste any URL to get an AI-powered summary and deep analysis." (p)
- **Input field:**
  - Full-width text input (`type="url"`)
  - Placeholder: "https://example.com/article"
  - Border rounds on focus (Tailwind: `focus:ring-2 focus:ring-blue-500`)
  - Inline validation error renders below the input field in red text
- **Analyse button:**
  - Label: "Analyse"
  - Primary action style (blue background, white text)
  - Shows a spinner icon and "Analysing…" label while a request is in-flight
  - Disabled (greyed out) when empty or in-flight

**Behaviour:**
- On valid submission the results area below immediately shows the loading/streaming state
- Form does not navigate away; results replace the placeholder inline

---

### 3.2 Streaming Results Area

**Location:** Below the URL input form, above the dashboard, visible only after a submission is made.

**Sections (rendered in order):**

1. **Status bar**
   - Pill badge showing current `status` with human-readable label and colour (see US-6 AC-6.3)

2. **Summary section**
   - Heading: "Summary"
   - Paragraph element that progressively receives streamed tokens
   - Blinking cursor indicator visible while streaming is in progress
   - Full text visible and static once complete

3. **Key Insights section** *(appears after streaming complete)*
   - Heading: "Key Insights"
   - Bulleted unordered list
   - Each insight is a `<li>` element
   - Section fades in once streaming completes

4. **Deep Analysis card** *(appears once background workflow completes or skeleton if in-progress)*
   - See section 3.3 below

---

### 3.3 Deep Analysis Card

**Location:** Below the Key Insights section in the streaming results area (home page) and as a card on the detail page.

**Elements:**

- **Heading:** "Deep Analysis"
- **Categories row:**
  - Label: "Categories:"
  - One pill/chip per category from `deep_analysis.categories[]`
  - Chips styled with distinct background per category domain (e.g. Technology=blue, Business=green, Science=teal, Politics=orange, Health=pink)
- **Sentiment row:**
  - Label: "Sentiment:"
  - Badge showing sentiment value (positive/negative/neutral/mixed) colour-coded as per AC-5.3
  - Confidence percentage adjacent to badge (e.g. "Positive — 87%")
- **Entities section:**
  - Three columns (or stacked on mobile): **People**, **Companies**, **Technologies**
  - Each column has a bold label heading followed by a list of extracted names
  - Empty columns show "None identified" in grey italic text
- **Skeleton state:** When workflow is pending, grey shimmer blocks replace the above content with "Deep analysis in progress…" text
- **Error state:** Red-tinted card with "Deep analysis unavailable" heading and error reason in smaller text

---

### 3.4 Dashboard

**Location:** Below the streaming results area (or directly below the form on first load with no active submission). Labelled "Past Analyses".

**Layout:**
- Responsive card grid (1 column mobile, 2 columns tablet, 3 columns desktop)
- Cards ordered newest-first

**Each card contains:**
- **Title** (h3): `submissions.title` — truncated to 2 lines with ellipsis overflow
- **URL** (small text, muted colour): full URL truncated at 60 characters
- **Status badge:** pill with current status label and colour (matching US-6 AC-6.3)
- **Category chips:** pills for each entry in `deep_analysis.categories[]` (max 3 shown; "+ N more" if overflow)
- **Date:** "DD MMM YYYY" formatted from `submissions.created_at`
- **Hover state:** card lifts with subtle box-shadow on hover; entire card is a link to `/submission/[id]`

**Empty state:** Centred illustration or icon + message: "No analyses yet. Enter a URL above to get started."

---

### 3.5 Filter Bar

**Location:** Above the dashboard card grid, below the "Past Analyses" heading.

**Elements:**
- **Label:** "Filter by category:"
- **Chip group:** One chip per distinct category value present in the dataset plus an "All" chip
- **All chip:** Always first; active by default (filled/bold); deselects any active category filter
- **Category chips:** Each selectable; selecting one deactivates "All" and activates the clicked chip; only one category can be active at a time
- **Active chip style:** Filled background matching the category colour scheme; white text
- **Inactive chip style:** Outlined border, category colour text, white/transparent background
- **Responsive:** On narrow screens, chip group wraps and a horizontal scroll is allowed

**Behaviour:**
- Selecting a chip immediately filters the dashboard grid without a full page reload (client-side filter with optional URL `?category=` sync)
- If the dataset has no deep_analysis entries yet (all pending), the filter bar is hidden

---

### 3.6 Detail Page Layout (`/submission/[id]`)

**Structure (top to bottom):**

1. **Navigation:** "← Back to Dashboard" link (returns to `/`)
2. **Page header:**
   - `submissions.title` as `<h1>` (fallback: URL)
   - URL displayed as a clickable external link below the h1
   - Status badge (same pill as dashboard)
   - Submission date: "Analysed on DD MMM YYYY at HH:MM"
3. **Summary card:**
   - Heading: "AI Summary"
   - Full untruncated summary text from `ai_summaries.summary`
4. **Key Insights card:**
   - Heading: "Key Insights"
   - Full numbered list from `ai_summaries.key_insights[]`
5. **Deep Analysis card:**
   - Full Deep Analysis card (see 3.3) — no truncation of entities
6. **Metadata footer (collapsed by default):**
   - "View technical details" toggle that expands to show: model used, token counts, latency, workflow run ID
7. **404 state:** Full-page centred message "Submission not found" + "← Return to Dashboard" link

---

## 4. Data Model

All tables reside in the Supabase PostgreSQL project in org `vercel_icfg_CGBkFMI5HEFCHqPlLZ9RB9sQ`, region `eu-west-2`.

### Table: `submissions`

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` | Unique submission identifier |
| `url` | `text` | NOT NULL | The URL submitted by the user |
| `title` | `text` | nullable | Page title extracted from HTML `<title>` tag |
| `content` | `text` | nullable | Fetched page body, truncated to 10,000 characters |
| `status` | `text` | NOT NULL, DEFAULT `'pending'`, CHECK IN (`pending`, `fetching`, `analysing`, `complete`, `error`) | Processing pipeline state |
| `error_message` | `text` | nullable | Human-readable error reason if `status = 'error'` |
| `created_at` | `timestamptz` | NOT NULL, DEFAULT `now()` | Timestamp of submission |

**Indexes:**
- `idx_submissions_status` on `status`
- `idx_submissions_created_at` on `created_at DESC`

---

### Table: `ai_summaries`

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` | Unique summary record ID |
| `submission_id` | `uuid` | NOT NULL, FK → `submissions(id)` ON DELETE CASCADE, UNIQUE | One-to-one link to submission |
| `summary` | `text` | nullable | Full streamed summary text from Claude |
| `key_insights` | `text[]` | nullable | Array of extracted key insight strings |
| `model_used` | `text` | nullable | AI model identifier (e.g. `claude-sonnet-4-5`) |
| `created_at` | `timestamptz` | NOT NULL, DEFAULT `now()` | Record creation timestamp |

**Indexes:**
- `idx_ai_summaries_submission_id` on `submission_id`

---

### Table: `deep_analysis`

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` | Unique deep analysis record ID |
| `submission_id` | `uuid` | NOT NULL, FK → `submissions(id)` ON DELETE CASCADE, UNIQUE | One-to-one link to submission |
| `categories` | `text[]` | nullable | Content category labels (e.g. `['technology', 'business']`) |
| `sentiment` | `text` | nullable, CHECK IN (`positive`, `negative`, `neutral`, `mixed`) | Overall content sentiment |
| `sentiment_confidence` | `numeric(3,2)` | nullable, CHECK BETWEEN 0 AND 1 | Confidence score for sentiment (0.00–1.00) |
| `entities` | `jsonb` | nullable | Structured entity data: `{ "people": [], "companies": [], "technologies": [] }` |
| `model_used` | `text` | nullable | AI model identifier used for this analysis |
| `created_at` | `timestamptz` | NOT NULL, DEFAULT `now()` | Record creation timestamp |

**Indexes:**
- `idx_deep_analysis_submission_id` on `submission_id`
- `idx_deep_analysis_categories` using GIN on `categories`

---

### Table: `workflow_runs`

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` | Internal record ID |
| `workflow_run_id` | `text` | UNIQUE, NOT NULL | Vercel Workflow run identifier (for idempotency) |
| `submission_id` | `uuid` | NOT NULL, FK → `submissions(id)` ON DELETE CASCADE | Associated submission |
| `status` | `text` | NOT NULL, DEFAULT `'started'`, CHECK IN (`started`, `fetching`, `analysing`, `categorising`, `extracting`, `complete`, `error`) | Workflow step status |
| `step` | `text` | nullable | Current step label for debugging |
| `error` | `text` | nullable | Error message if `status = 'error'` |
| `started_at` | `timestamptz` | NOT NULL, DEFAULT `now()` | Workflow start timestamp |
| `completed_at` | `timestamptz` | nullable | Timestamp when workflow reached `complete` or `error` |

**Indexes:**
- `idx_workflow_runs_submission_id` on `submission_id`
- `idx_workflow_runs_workflow_run_id` on `workflow_run_id`

---

### Table: `ai_usage_log`

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` | Log entry ID |
| `submission_id` | `uuid` | NOT NULL, FK → `submissions(id)` ON DELETE CASCADE | Associated submission |
| `endpoint` | `text` | nullable | API endpoint that triggered the call (e.g. `/api/analyse`, `/api/workflow`) |
| `model` | `text` | nullable | AI model used (e.g. `claude-sonnet-4-5`) |
| `prompt_tokens` | `integer` | nullable | Input token count |
| `completion_tokens` | `integer` | nullable | Output token count |
| `total_tokens` | `integer` | nullable | Total tokens consumed |
| `latency_ms` | `integer` | nullable | End-to-end AI call latency in milliseconds |
| `created_at` | `timestamptz` | NOT NULL, DEFAULT `now()` | Log entry timestamp |

**Indexes:**
- `idx_ai_usage_log_submission_id` on `submission_id`
- `idx_ai_usage_log_created_at` on `created_at DESC`

---

## 5. API Endpoints

### POST `/api/analyse`

**Purpose:** Accepts a URL, fetches its content server-side, runs Claude `streamText` to generate a summary and key insights, persists results.

**Request:**
```json
{
  "url": "https://example.com/article"
}
```

**Response:** Server-Sent Events stream (text/event-stream) with AI SDK streaming format. Final event includes structured metadata.

**On completion (persisted to DB):**
- `submissions`: status updated to `'analysing'` during stream, `'complete'` on finish (or `'error'` on failure)
- `ai_summaries`: row inserted/upserted with `summary`, `key_insights`, `model_used`
- `ai_usage_log`: row inserted with token counts and latency
- Triggers: fires `POST /api/workflow` asynchronously with `submission_id`

**Error responses:**

| Status | Body | Condition |
|--------|------|-----------|
| 400 | `{ "error": "url is required" }` | Missing `url` field |
| 400 | `{ "error": "Invalid URL format" }` | URL does not match `https?://` |
| 422 | `{ "error": "Failed to fetch URL: HTTP <code>" }` | Target URL returned non-2xx |
| 503 | `{ "error": "URL unreachable: <reason>" }` | DNS or connection failure |
| 500 | `{ "error": "AI analysis failed" }` | Claude API error |

---

### POST `/api/workflow`

**Purpose:** Background deep analysis — categorisation, sentiment, entity extraction. Idempotent via `workflowRunId`.

**Request:**
```json
{
  "submissionId": "uuid",
  "workflowRunId": "vercel-workflow-run-id"
}
```

**Response:**
```json
{
  "success": true,
  "workflowRunId": "vercel-workflow-run-id"
}
```

**Behaviour:**
- If a `workflow_runs` row with `workflow_run_id` already exists and `status = 'complete'`, returns 200 immediately (idempotent no-op)
- Updates `workflow_runs.status` through: `started` → `fetching` → `analysing` → `categorising` → `extracting` → `complete`
- On completion: inserts row into `deep_analysis`, updates `submissions.status = 'complete'`
- On error: sets `workflow_runs.status = 'error'`, sets `workflow_runs.error`, sets `submissions.status = 'error'`

**Error responses:**

| Status | Body | Condition |
|--------|------|-----------|
| 400 | `{ "error": "submissionId is required" }` | Missing field |
| 404 | `{ "error": "Submission not found" }` | `submissionId` not in DB |
| 500 | `{ "error": "Workflow failed: <reason>" }` | Internal error |

---

### GET `/api/submissions`

**Purpose:** List all past submissions with joined summary and deep analysis data. Supports category filtering.

**Query parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `category` | `string` (optional) | Filter by category value (array-contains match) |
| `limit` | `integer` (optional, default 20, max 100) | Number of results to return |
| `offset` | `integer` (optional, default 0) | Pagination offset |

**Response:**
```json
{
  "submissions": [
    {
      "id": "uuid",
      "url": "https://example.com",
      "title": "Example Article",
      "status": "complete",
      "created_at": "2026-03-27T13:00:00Z",
      "categories": ["technology", "business"],
      "sentiment": "positive",
      "sentiment_confidence": 0.87
    }
  ],
  "total": 42,
  "limit": 20,
  "offset": 0
}
```

**Notes:**
- `categories` and `sentiment` are null when no `deep_analysis` row exists for the submission
- Results ordered by `submissions.created_at DESC`
- Uses a single SQL JOIN — no N+1 queries

**Error responses:**

| Status | Body | Condition |
|--------|------|-----------|
| 500 | `{ "error": "Failed to fetch submissions" }` | DB error |

---

### GET `/api/submissions/[id]`

**Purpose:** Fetch the full detail record for a single submission including all analysis data.

**Path parameter:** `id` — UUID of the submission

**Response:**
```json
{
  "submission": {
    "id": "uuid",
    "url": "https://example.com",
    "title": "Example Article",
    "status": "complete",
    "error_message": null,
    "created_at": "2026-03-27T13:00:00Z"
  },
  "summary": {
    "id": "uuid",
    "summary": "Full summary text...",
    "key_insights": ["Insight one", "Insight two", "Insight three"],
    "model_used": "claude-sonnet-4-5",
    "created_at": "2026-03-27T13:00:10Z"
  },
  "deep_analysis": {
    "id": "uuid",
    "categories": ["technology"],
    "sentiment": "positive",
    "sentiment_confidence": 0.87,
    "entities": {
      "people": ["Elon Musk"],
      "companies": ["Tesla", "SpaceX"],
      "technologies": ["AI", "Rocket Engine"]
    },
    "model_used": "claude-sonnet-4-5",
    "created_at": "2026-03-27T13:00:25Z"
  },
  "workflow_run": {
    "id": "uuid",
    "workflow_run_id": "wf_abc123",
    "status": "complete",
    "step": null,
    "error": null,
    "started_at": "2026-03-27T13:00:05Z",
    "completed_at": "2026-03-27T13:00:25Z"
  }
}
```

**Notes:**
- `summary`, `deep_analysis`, and `workflow_run` are `null` (not omitted) if no corresponding row exists
- Uses a single DB query with LEFT JOINs

**Error responses:**

| Status | Body | Condition |
|--------|------|-----------|
| 404 | `{ "error": "Submission not found" }` | No row with that ID |
| 400 | `{ "error": "Invalid submission ID format" }` | ID is not a valid UUID |
| 500 | `{ "error": "Failed to fetch submission" }` | DB error |

---

## 6. Error Handling

### 6.1 URL Fetch Failures

| Scenario | Handling |
|----------|----------|
| Non-2xx HTTP status from target URL | Set `submissions.status = 'error'`, `error_message = "Failed to fetch URL: HTTP <status_code>"`. Return HTTP 422 from `/api/analyse`. Show error in UI results area. |
| DNS resolution failure | Set status to `'error'`, `error_message = "URL unreachable: DNS resolution failed"`. Return HTTP 503. |
| Connection timeout (>30s) | Set status to `'error'`, `error_message = "URL unreachable: Connection timed out"`. Return HTTP 503. |
| Content too large (>1MB HTML) | Truncate content to 10,000 characters, log a warning, continue with analysis. Do not error. |
| Redirect loop (>5 redirects) | Set status to `'error'`, `error_message = "URL unreachable: Too many redirects"`. Return HTTP 503. |

### 6.2 AI / Streaming Errors

| Scenario | Handling |
|----------|----------|
| Claude API unavailable | Terminate stream, set `submissions.status = 'error'`, `error_message = "AI service unavailable"`. Return HTTP 500 with `{ "error": "AI analysis failed" }`. Show retry prompt. |
| Claude API rate limit (429) | Retry with exponential backoff up to 3 times. If all retries fail, set status to `'error'`. |
| Streaming connection dropped mid-stream | Save partial summary to `ai_summaries.summary` (if any text was received). Set `key_insights = []`. Mark status `'error'`. UI shows "Connection lost" message. |
| Claude returns malformed JSON for key_insights | Fall back to empty `[]` array for `key_insights`, log error, continue. Summary text is preserved. |
| Token limit exceeded | Claude will truncate naturally; record partial result. Log a warning in `ai_usage_log`. |

### 6.3 Workflow / Deep Analysis Errors

| Scenario | Handling |
|----------|----------|
| Workflow invocation fails (Vercel error) | Log error. `submissions.status` remains at `'analysing'`. Deep Analysis card shows skeleton indefinitely (or until a manual retry). |
| Deep analysis Claude call fails | Set `workflow_runs.status = 'error'`, capture error in `workflow_runs.error`. Deep Analysis card shows "Deep analysis unavailable" with reason. `submissions.status` is set to `'error'`. |
| Workflow duplicate invocation | `workflowRunId` uniqueness check in `workflow_runs` table prevents duplicate processing. Duplicate call returns 200 (idempotent). |
| Workflow timeout (>5 min) | Vercel Workflow timeout triggers. Set `workflow_runs.status = 'error'`, `error = "Workflow timed out"`. |

### 6.4 Database Errors

| Scenario | Handling |
|----------|----------|
| Supabase connection failure on submission | Return HTTP 500 with `{ "error": "Service temporarily unavailable" }`. No submission row is created. |
| Constraint violation (e.g. duplicate workflow run) | Catch unique constraint errors; treat as idempotent success for workflow runs. |
| Row not found | Return HTTP 404 with `{ "error": "Submission not found" }`. |

### 6.5 Timeouts Summary

| Operation | Timeout | Action on Timeout |
|-----------|---------|------------------|
| Server-side URL fetch | 30 seconds | Error with "Connection timed out" |
| Claude streaming call | 60 seconds | Error with "AI response timed out" |
| Vercel Workflow total duration | 5 minutes | Workflow error state |
| API route handler (Vercel) | 60 seconds (Pro plan) | HTTP 504 returned to client |

---

## 7. Out of Scope

The following features and capabilities are explicitly **not included** in version 1.0:

1. **Authentication & authorisation** — no user accounts, no login, no row-level security
2. **Rate limiting** — no per-IP or per-session request throttling
3. **PDF, DOCX, or binary file parsing** — only HTML pages are supported; file uploads are not supported
4. **Multi-language support** — UI and AI prompts are English-only; non-English content is not explicitly handled
5. **Real-time collaboration** — no shared workspaces, no multi-user simultaneous analysis
6. **User-configurable AI settings** — no model selection UI, no custom prompt entry, no temperature controls
7. **Notifications** — no email, SMS, or push notifications when background analysis completes
8. **Export / sharing** — no PDF export, no shareable public links with access control
9. **Re-analysis** — no ability to re-trigger analysis on an existing submission (fresh submission only)
10. **Content caching** — no deduplication of submissions for the same URL; each submission is independent
11. **Mobile-native application** — web only (responsive Tailwind CSS, not a native iOS/Android app)
12. **Scheduled / batch analysis** — no cron-triggered or bulk URL submission
13. **Webhook callbacks** — no outbound webhook to notify external systems when analysis completes
14. **Analytics dashboard** — no admin view of aggregate token usage, cost, or submission trends

---

*End of SPEC.md*
