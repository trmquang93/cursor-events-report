# Cursor usage report

Upload a Cursor **usage-events** CSV export and get an interactive usage dashboard in the browser. No server required — parsing and charts run locally.

## Quick start

1. Open `index.html` in a browser (or serve the folder with any static server).
2. Drop your `usage-events-*.csv` file.
3. Click **Generate report**.

## Features

- Headline stats: total tokens (incl./excl. cache), input, output
- Daily input vs output line chart
- Daily event volume
- Hour-of-day heatmap bars with y-axis (UTC)
- Model mix: events, token share, billing kind, composition
- Model detail table and largest single events

## Data

Expects the standard Cursor export columns: `Date`, `Model`, `Input (w/o Cache Write)`, `Cache Read`, `Output Tokens`, `Total Tokens`, etc.

Your CSV is never uploaded anywhere.

## Files

| File | Purpose |
|------|---------|
| `index.html` | Upload home page |
| `report.html` | Generated report view |
| `analyze.js` | CSV parse and aggregation |
| `styles.css` | Shared styles |

## License

MIT
