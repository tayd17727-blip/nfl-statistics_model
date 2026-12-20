const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.THESPORTSDB_V1_KEY || "123";

app.use(express.static(path.join(__dirname, "public")));

async function sportsDb(endpoint) {
  const url = `https://www.thesportsdb.com/api/v1/json/${API_KEY}/${endpoint}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`SportsDB returned ${response.status}`);
  return response.json();
}

app.get("/api/health", (_req, res) => res.json({ ok: true, app: "SportsIQ" }));

app.get("/api/team-search", async (req, res) => {
  try {
    const name = String(req.query.name || "").trim();
    if (!name) return res.status(400).json({ error: "Enter a team name." });
    res.json(await sportsDb(`searchteams.php?t=${encodeURIComponent(name)}`));
  } catch (error) {
    res.status(502).json({ error: "Team search failed.", detail: error.message });
  }
});

app.get("/api/player-search", async (req, res) => {
  try {
    const name = String(req.query.name || "").trim();
    if (!name) return res.status(400).json({ error: "Enter a player name." });
    res.json(await sportsDb(`searchplayers.php?p=${encodeURIComponent(name)}`));
  } catch (error) {
    res.status(502).json({ error: "Player search failed.", detail: error.message });
  }
});

app.get("/api/team/:id", async (req, res) => {
  try {
    res.json(await sportsDb(`lookupteam.php?id=${encodeURIComponent(req.params.id)}`));
  } catch (error) {
    res.status(502).json({ error: "Team lookup failed.", detail: error.message });
  }
});

app.listen(PORT, () => console.log(`SportsIQ listening on ${PORT}`));
