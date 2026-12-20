NFL Statistics Model
====================

Files
- public/index.html: website interface
- server.js: Express server and public data proxies
- package.json: dependencies and start command

Run locally:
1. Install Node.js 18 or newer.
2. Run: npm install
3. Run: npm start
4. Open http://localhost:3000

Deploy to Render:
- Create a Web Service connected to this GitHub repository.
- Runtime: Node
- Build command: npm install
- Start command: npm start
- No API key is required.

Data:
- ESPN public NFL scoreboard endpoint
- nflverse player_stats CSV releases

The 2026 weekly player file may not yet be published or complete. If unavailable, use a completed season such as 2025. Data availability and update timing are controlled by the providers.
