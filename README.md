# Digital Cow Dung Bank

Full-stack React/Vite and Express/SQLite operations platform for circular cow-dung collection across Karnataka/Bengaluru.

## Run locally

```powershell
npm install
npm run dev
```

Local development uses the PostgreSQL connection settings in the ignored `.env` file. `npm run dev` starts the Vite and Express services on separate development ports; the API seeds its data on the first request when the database has no users.

## Features

- 15 seeded farmers across North, South, and East Bengaluru clusters
- Live biomass listings and pickup status updates
- 3 active milk-run routes and route optimization endpoint
- 2 biogas plants with capacity and slurry metrics
- Role switching and slurry requests
- Leaflet collection network map
- SQLite local database with PostgreSQL/PostGIS migration plan

## Vercel deployment

Production: https://cow-swart.vercel.app

The React app and Express API share the same domain. Configure `DATABASE_URL` (pooled PostgreSQL URL), `DIRECT_URL` (direct PostgreSQL URL), and a strong `JWT_SECRET` in the Vercel Production environment before deploying.

```powershell
npx vercel login
npx vercel --prod
```

The approved Azure architecture remains documented in `.azure/project-plan.md`.
