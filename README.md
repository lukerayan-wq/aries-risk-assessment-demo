# ARIES — Risk Assessment Demo

**Business Risk Assessment Demo** (`aries-risk-assessment-demo`) is an interactive, zero-backend static web demonstration showing how an initiative moves from initial launch idea to persistent Business Profile, simulated readiness assessment, action remediation, and audit-ready exports.

> **Simulation & Scope Notice:** All scenarios, findings, ratings, and owners in this demo are **fictional** and generated deterministically in your browser (**SIMULATED AI ONLY — NO LIVE LLM INFERENCE**). It is an interactive UI walkthrough only, not production risk software or approved institutional methodologies.

## What You Can Try

1. **First-Launch Mode Chooser:** Start directly with **(A) Guided Demo** (6-step floating/mobile spotlight tooltips), **(B) Explore Freely**, or **(C) Register Business Idea** — with optional **"Don't show again"** preference and topbar **Guide / Start Tour** reopening.
2. **One Card Per Business & Clean Blank Runs:** Dashboard shows strictly one card per fictional business (`Northstar Retail`, `Harborline Transit`, plus any idea you register or sample preset like `Boutique Pop-Up Merch Drop` / `Cross-Border Subscription Box`). Click **Start New Assessment** to launch a clean blank run without duplicating cards; past runs and historical snapshots remain separated under **Assessment History**. Inputs persist strictly in your browser (`localStorage`) — please enter illustrative examples only and avoid confidential, proprietary, or personal data.
3. **Plain-English Simulated Risk Assessment & 5×4 Guide:** Trigger a deterministic readiness check directly from any Business Profile or blank Overview. Each card explains risk titles in plain English (`What could happen?`, `Why it matters:`, `Suggested action:`, expandable `Why flagged?`, simulation disclaimer, plus an expandable `How Risk Levels Are Scored (5 × 4 Guide)`). Custom free-text inputs disclose transparent starter-checklist fallback mode rather than pretending live AI understanding.
4. **Inline Missing-Risk Discovery & Editable Register:** Click **Run Simulated AI Risk Review** on Overview to inspect unrecorded business-context risks inline (Suggested, Staged, Accepted, and Dismissed separated with expandable rationale/evidence-limit/treatment panels and locked-snapshot protection — no pop-up overlay), edit rows in Compact (`10` columns) or Full (`19` columns) views, assign owners, and download HTML, Markdown, or formula-safe CSV exports.

> **Fictional Entities & Non-Affiliation:** All sample company names, products, leads, and risk briefs are purely synthetic placeholders unaffiliated with any real employer, payment provider, or financial institution.

## Local Static Preview

Serve the repository root with any static file server (zero build steps or backend dependencies):

```bash
python -m http.server 8020 --bind 127.0.0.1
```

Open `http://127.0.0.1:8020/` in a fresh browser profile / Private window.

## Files Included

- `index.html`, `styles.css`, `demo_data.js`, `demo_api.js`, `app.js` — self-contained static application with relative asset paths (compatible with root URLs and GitHub Pages project subpaths such as `/aries-risk-assessment-demo/`).
- `.nojekyll` — disables Jekyll processing on GitHub Pages.
- `SECURITY.md` — client-side static security, XSS escaping, and CSV formula-neutralization summary.
- `LICENSE_DECISION.md` — `All rights reserved` copyright notice (for portfolio and recruiter evaluation viewing only; no open-source grant).
