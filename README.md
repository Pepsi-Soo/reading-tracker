# Reading Tracker

A minimalist, high-contrast, **zero-build static web application** for tracking multi-month daily reading plans (~30 min/day). Designed to deploy directly on **GitHub Pages** and be easily forked or customized for any reading list.

## Features

- **Top-Level Interactive Check-In Matrix**: Monthly heatmap covering every day of your plan, with one-click check-in (defaults to `dailyTargetMinutes`), inline duration editing, live KPIs (days completed, cumulative hours, current/best streak, overall progress), and unit-level synced bubbles.
- **Built-in Focus Timer**: Compact countdown timer (customizable minutes, Start / Pause / Reset) with one-click check-in upon completion.
- **Strict Template vs. Personal Data Separation**:
  - All plan metadata, stages, units, dates, books, breakdowns, guiding questions, and link tips live in [`data/plan.json`](data/plan.json) (the included 135-day plan is strictly a **reference template**).
  - All user check-ins, moods/custom tags, guiding question answers, reflections, rewards, stage takeaways, and final synthesis notes auto-save to `localStorage`.
- **Three-Scope Archive Exports**:
  - **Current Unit**, **Current Stage**, or **Full Plan Archive**
  - **Obsidian-ready Markdown (`.md`)** with YAML frontmatter, `[[wikilinks]]`, and user notes
  - **Monochrome Print / Save as PDF** via dedicated `@media print` stylesheet
  - **JSON Backup & Restore** + **in-browser `plan.json` Import / Download**
- **Light / Dark Mode** + **Optional GitHub Gist Sync** (token & Gist ID stored strictly in local `localStorage`, never committed).

## Repository Structure

```text
.
├── index.html        # Semantic application shell & modals
├── styles.css        # Ink-on-paper Light/Dark design system & @media print
├── app.js            # Zero-dependency ES6 application logic
├── data/
│   └── plan.json     # Decoupled reading plan data (reference template)
└── README.md
```

## Local Preview

Because the app fetches `data/plan.json`, serve the repository root over HTTP:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` in your browser.

## Deploy to GitHub Pages (Zero Build)

1. Fork or push this repository to GitHub.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select your branch (e.g. `main`) and folder `/ (root)`, then click **Save**.
4. Your tracker will be live at `https://<username>.github.io/<repo>/` within a minute.

## Customize for Your Own Reading Plan

You have two options:

1. **Edit `data/plan.json` directly** in your fork (best if you want your own custom default on GitHub Pages).
2. **Import in the browser**: Click **设置 / 同步 (Settings / Sync)** → download the current `plan.json` as a template, edit it, and upload your custom JSON directly in the app.

### Minimal `data/plan.json` Schema

```json
{
  "schemaVersion": "1.0",
  "id": "my-reading-plan-2027",
  "isReferenceTemplate": false,
  "title": "My Reading Plan · 2027",
  "startDate": "2027-01-01",
  "endDate": "2027-03-31",
  "dailyTargetMinutes": 30,
  "stages": [
    {
      "id": "stage-1",
      "code": "Stage 1",
      "title": "Foundations",
      "startDate": "2027-01-01",
      "endDate": "2027-01-31",
      "theme": "Optional stage theme summary",
      "units": [
        {
          "id": "unit-01",
          "code": "Unit 01",
          "title": "Unit Title",
          "startDate": "2027-01-01",
          "endDate": "2027-01-15",
          "dimension": "External / Inner",
          "difficulty": "2/5",
          "books": [{ "title": "Book Title", "author": "Author", "wikiLink": "Book Title" }],
          "breakdown": ["Day 1-7: Part I", "Day 8-15: Part II"],
          "guidingQuestions": ["Question 1?", "Question 2?"],
          "linkTips": ["Optional cross-book or lecture tip"]
        }
      ]
    }
  ]
}
```

## Optional Cross-Device Sync (GitHub Gist)

1. Create a GitHub Personal Access Token with **`gist`** permission only.
2. Open **设置 / 同步** in the app, paste your token, leave **Gist ID** blank on first push, and click **推送到 Gist (Push)**.
3. A private (secret) Gist is created automatically and its Gist ID is saved locally. On another device, enter the same token and Gist ID and click **从 Gist 拉取 (Pull)**.

> Never commit your Personal Access Token or personal reading exports to a public repository.