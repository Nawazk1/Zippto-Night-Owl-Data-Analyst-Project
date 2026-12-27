# Quick Commerce Delivery & Business Analytics Dashboard

A responsive React dashboard for order, revenue, delivery, refund, city, and A/B experiment analysis. Built with React, Vite, Recharts, and Tailwind CSS.

## Run locally

```bash
npm ci
npm run dev
```

The pre-dev and pre-build steps generate compact, filter-aware JSON aggregates from the included CSV files. Executive and analysis views load these aggregates first; the full CSVs are fetched only when the Raw Data Explorer is opened. This keeps the initial dashboard payload small while preserving the full paginated explorer.

## Data sources

The supplied `dashboard_orders.csv` and `dashboard_experiment.csv` files are included under `public/data/`. The dashboard analyzes them separately, excludes test orders from business metrics, and also provides upload controls for replacement files.

## Build and deploy

```bash
npm run lint
npm run build
```

For Vercel, use the repository root as the Root Directory, `npm run build` as the Build Command, and `dist` as the Output Directory. No environment variables are required.