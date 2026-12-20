# SportsIQ starter

A small Node.js + Express starter with TheSportsDB team and player search endpoints.

## Run locally
1. Install Node.js 18 or newer.
2. In this folder run `npm install`.
3. Run `npm start`.
4. Open `http://localhost:3000`.

## Deploy
Create a GitHub repository and upload the contents of this folder (not the ZIP itself).
On Render, create a Web Service connected to that repository:
- Build command: `npm install`
- Start command: `npm start`

Optional environment variable:
- `THESPORTSDB_V1_KEY`: your TheSportsDB V1 API key. The starter defaults to the public demo key `123`.

This is a starter project. Availability and fields depend on TheSportsDB API access. It currently provides data search, not validated player projections or predictions.
