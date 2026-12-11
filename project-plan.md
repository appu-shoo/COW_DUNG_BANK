# Digital Cow Dung Bank — Azure Project Plan

**Status:** Approved for implementation

## Product requirements
- Full-stack React/Vite/TypeScript/Tailwind/Framer Motion/Lucide/Leaflet dashboard.
- Express/TypeScript REST API with SQLite zero-config data and PostgreSQL/PostGIS migration path.
- CORS-enabled API; auth and role switching; biomass listings; cluster map; route optimization; pickup updates; plant metrics; slurry requests.
- Seed 15 farmers across 3 Bengaluru/Karnataka clusters, 2 plants, active routes, and slurry inventory.
- Responsive, accessible civic-tech UI with public read-only operational view and demo role switching.

## Architecture
- `client/`: Vite SPA, deployed to Azure Static Web Apps.
- `server/`: Express API in a Docker/Azure Container Apps deployment.
- `database/`: SQLite locally; Azure Storage mount or managed PostgreSQL for production persistence.
- Shared REST contract, health endpoint, seed script, and CORS allow-list.

## Azure deployment goals
- Public frontend: `https://dcdb.azurestaticapps.net` (or Azure-generated unique hostname).
- Public API: Azure Container Apps with HTTPS ingress and generated `*.azurecontainerapps.io` URL.
- Resource group: `rg-digital-cow-dung-bank`.
- Region: `Central India`.
- CI/CD: GitHub Actions on `main` or Azure Developer CLI (`azd up`).
- Zero secrets in source: configure API URL and JWT secret as deployment variables.

## Delivery milestones
1. Scaffold monorepo and approved product requirements.
2. Build seeded SQLite API and role-aware REST routes.
3. Build the Leaflet map, dashboard, farmer, route, plant, and slurry experiences.
4. Add Docker and Azure infrastructure-as-code.
5. Build and smoke-test locally.
6. Deploy publicly when Azure CLI authentication and subscription access are available.

## Current implementation status
- Monorepo, REST API, SQLite seed, dashboard, deployment files, and Azure infrastructure artifacts implemented.
- Public deployment remains pending Azure CLI authentication and a subscription-scoped resource deployment. Azure CLI was not available in the build environment.

## Scale and migration path
- SQLite is suitable for local demo and small single-instance workloads.
- PostgreSQL/PostGIS supersedes SQLite for multi-instance deployment, geospatial indexing, and concurrent write scaling.
- Route solver can move from nearest-neighbor heuristics to OR-Tools or Azure Container Jobs when volume grows.
