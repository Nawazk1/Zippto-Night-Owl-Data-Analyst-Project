# Quick Commerce Delivery & Business Analytics Dashboard

A responsive React dashboard for quick-commerce order, revenue, delivery, refund, city, and A/B experiment analysis. Built with React, Vite, Recharts, and Tailwind CSS.

## Run locally

```bash
npm ci
npm run dev
```

## Data sources

The supplied `dashboard_orders.csv` and `dashboard_experiment.csv` files are included under `public/data/` and load automatically when the dashboard opens. The dashboard also provides upload controls if you want to analyze replacement CSVs.

The orders and experiment files are analyzed separately. Test orders are excluded from business metrics. The dashboard includes filterable KPIs and charts, an experiment comparison, a searchable and paginated explorer, and data-quality checks.

## Build and deploy

```bash
npm run lint
npm run build
```

For Vercel, use the repository root as the Root Directory, `npm run build` as the Build Command, and `dist` as the Output Directory. No environment variables are required for the CSV-upload mode.