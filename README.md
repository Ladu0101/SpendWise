# SpendWise

SpendWise is a responsive personal-finance dashboard for tracking income, expenses, category budgets, and savings goals in Kenyan shillings. It includes a left-side navigation, searchable transactions, interactive reports, and automatically refreshed local dates.

## Run locally

Install dependencies and start the Vite development server:

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. Because the app uses Vite modules and bundled dependencies, serve it through Vite rather than opening `index.html` directly or using a plain static Live Server session.

## Demo mode

Without Supabase settings, SpendWise opens a sample dashboard and stores changes in this browser's local storage. Demo mode has no account authentication or cloud sync.

## Secure accounts and cloud sync

1. Create a Supabase project.
2. Copy `.env.example` to `.env.local`.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the project's URL and public anon/publishable key. Never put a service-role key in the browser app.
4. Run `database/schema.sql` in the Supabase SQL editor to create the account-scoped finance table and row-level security policies.
5. Restart the Vite server and create an account from the SpendWise sign-in screen.

Each signed-in account stores its transactions, budgets, and goals in a single row protected by Supabase row-level security. A browser-local cache supports continuity if the cloud connection is temporarily unavailable; the dashboard reports sync errors instead of hiding them.

## Features

- Add, edit, search, filter, and delete income and expense entries.
- Track total income, expenses, balance, category budgets, and savings goals.
- See spending categories, monthly cash flow, budget warnings, and trend reports.
- Export a JSON backup or clear account data from Settings.
- Dashboard date and new-transaction date follow the device's local calendar and roll over at midnight.

## Checks

```sh
npm test
npm run build
```
