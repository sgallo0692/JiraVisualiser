# PI Roadmap Timeline UI

React roadmap app that renders a gantt-style timeline from an XLSX spreadsheet.

It is configured for:
- Sprint cadence `PI14.1` through `PI14.5` and `PI14.IP`
- Start date `PI14.1 = Monday, Feb 23, 2026`
- Team grouping by `Team Assigned`
- Filtering to only `Above Team's Snap Line`
- Epic detail panel with Jira, Parent Link, Program Link, and Bet Link
- Drag-and-drop epic rescheduling between sprint cells (local in-browser edits)
- Export of the active filtered view to `PNG`, `PDF`, or `CSV`

## Quick start

```bash
npm install
npm run ingest
npm run dev
```

## Data source and refresh

Default input file:
- `data/roadmap-source.xlsx`

Generate roadmap JSON from the spreadsheet:

```bash
npm run ingest
```

Use a different spreadsheet path:

```bash
npm run ingest -- ./path/to/another-file.xlsx
```

Output file:
- `src/data/roadmap-data.json`

## Confluence and Jira links

Set your Atlassian base URLs in `.env`:

```bash
VITE_JIRA_BASE_URL=https://your-company.atlassian.net
VITE_CONFLUENCE_BASE_URL=https://your-company.atlassian.net
```

Notes:
- Jira links open as `/browse/<issue-key>`
- Parent/Program/Bet links open a Confluence search for the PMO key

## Embed mode for Confluence iframes

The app supports embed mode with query params:
- `?embed=1`

Example:

```html
<iframe src="https://your-hosted-roadmap-url/?embed=1" width="100%" height="980" style="border:0;" allowfullscreen></iframe>
```

The non-embed view includes a copyable iframe snippet.

## Rescheduling and export

- Drag an epic card to another sprint cell to reschedule.
- In Year mode, dropping into a month maps to the first sprint that starts in that month.
- Team changes are intentionally blocked; drag/drop only changes timing.
- `Reset reschedules` restores all sprint values from the spreadsheet.
- Export buttons always use the current view state:
  - active Team filter
  - active Search query
  - local drag/drop reschedules

## Build

```bash
npm run build
npm run preview
```
