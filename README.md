# Real Pay Atlas

A global purchasing-power and job-offer simulator that shows what a paycheck actually buys across **36 US and international cities** after local taxes, rent, groceries, transit, utilities, dining, and live currency exchange.

**Live Demo:** [https://clayfolks.github.io/real-pay-atlas/](https://clayfolks.github.io/real-pay-atlas/)

## Key Features

- **Offer vs. Offer & City Comparison:** Compare two cities and salaries side by side in their native currencies with automatic USD normalization via the [Frankfurter REST API](https://api.frankfurter.app/) (ECB reference rates) and seamless fallback to bundled offline rates (`data/fallback-rates.json`).
- **Equivalent Salary & Hours to Pay Rent:** Instantly calculate the exact gross salary needed in City B to match your monthly leftover savings in City A, plus how many net work hours per month go to rent (based on 160 work hours/month) using pure SVG charts.
- **Lifestyle & Savings Goal Controls:** Toggle housing tier (Roommate, Studio, 1-Bedroom), commute mode (Public Transit vs. Car), dining habits (Mostly Cook, Balanced, Dine Out), and a monthly savings/debt target slider with pass/gap indicators.
- **Starter Scenarios & Saved Comparisons:** Load 8 curated matchups (including *New Grad NYC vs. Remote Austin*, *US Remote vs. Lisbon*, *London vs. Toronto*, and *Seattle vs. Tokyo*) or save, reload, and delete custom comparisons in `localStorage`.
- **36-City Explorer:** Search, filter by region (US, Europe, Asia-Pacific, Americas), and sort cities by leftover surplus, rent hours, effective tax rate, or rent cost.

## Screenshots

| Compare Offers (Desktop) | Equivalent Salary & Charts |
| --- | --- |
| ![Compare Offers](docs/screenshots/compare.png) | ![Equivalent Salary and Charts](docs/screenshots/charts.png) |

| City Explorer (36 Cities) | Presets & Saved Comparisons |
| --- | --- |
| ![City Explorer](docs/screenshots/explorer.png) | ![Presets and Saved](docs/screenshots/saved.png) |

| Mobile Viewport |
| --- |
| <img src="docs/screenshots/mobile.png" alt="Mobile view" width="320"> |

## Stack & Project Structure

- `web/` — Zero-build plain HTML, CSS, and ES-module JavaScript PWA with relative paths, `manifest.webmanifest`, and offline `sw.js`.
- `data/` — Canonical JSON datasets (`cities.json`, `presets.json`, `fallback-rates.json`), synced to `web/data/` and `mobile/data/` via `npm run sync`.
- `api/` — Express RESTful API (`/api/health`, `/api/cities`, `/api/cities/:id`, `/api/presets`, `/api/rates`, `/api/compare`) that also serves `/web`.
- `mobile/` — Complete React Native (Expo) app sharing the same calculation engine and JSON data.
- `tests/` — Node built-in test runner suite covering tax/savings math, FX fallback, data integrity, REST API endpoints, and PWA/manifest checks.

## Running Locally

### 1. Web App + REST API
```bash
npm install
npm test
npm start
# Open http://localhost:3000
```

### 2. Sync Canonical Data (after editing `data/` or `web/js/calc.js`)
```bash
npm run sync
```

### 3. React Native (Expo) Mobile App
```bash
cd mobile
npm install
npm start
```

## License

MIT License — see [LICENSE](LICENSE) for details.
