
const express = require("express");
const path = require("path");
const { parse } = require("csv-parse/sync");

const app = express();
const PORT = process.env.PORT || 3000;
const CURRENT_SEASON = Number(process.env.NFL_SEASON || new Date().getFullYear());

app.use(express.static(path.join(__dirname, "public")));

async function fetchText(url) {
  const response = await fetch(url, {
    headers: { "User-Agent": "NFL-Statistics-Model/1.1" }
  });

  if (!response.ok) {
    throw new Error(`Source returned ${response.status}`);
  }

  return response.text();
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    app: "NFL Statistics Model",
    season: CURRENT_SEASON
  });
});

app.get("/api/scoreboard", async (_req, res) => {
  try {
    const response = await fetch(
      "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard"
    );

    if (!response.ok) {
      throw new Error(`ESPN returned ${response.status}`);
    }

    res.json(await response.json());
  } catch (error) {
    res.status(502).json({
      error: "Could not load the NFL scoreboard",
      detail: error.message
    });
  }
});

app.get("/api/player-stats", async (req, res) => {
  const name = String(req.query.name || "").trim().toLowerCase();
  const season = Number(req.query.season || CURRENT_SEASON);

  if (!name) {
    return res.status(400).json({ error: "Enter a player name." });
  }

  if (!Number.isInteger(season) || season < 1999 || season > CURRENT_SEASON) {
    return res.status(400).json({ error: "Choose a valid season." });
  }

  try {
    const url =
      `https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_${season}.csv`;

    const csv = await fetchText(url);

    const rows = parse(csv, {
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true
    });

    const matches = rows.filter(row =>
      String(row.player_display_name || row.player_name || "")
        .toLowerCase()
        .includes(name)
    );

    if (!matches.length) {
      return res.json({
        season,
        player: req.query.name,
        games: [],
        message: "No matching player rows found."
      });
    }

    const games = matches.map(row => ({
      player: row.player_display_name || row.player_name || "",
      team: row.recent_team || row.team || "",
      opponent: row.opponent_team || row.opponent || "",
      week: row.week || "",
      season: row.season || season,
      completions: number(row.completions),
      attempts: number(row.attempts),
      passingYards: number(row.passing_yards),
      passingTDs: number(row.passing_tds),
      interceptions: number(row.interceptions),
      carries: number(row.carries),
      rushingYards: number(row.rushing_yards),
      rushingTDs: number(row.rushing_tds),
      receptions: number(row.receptions),
      targets: number(row.targets),
      receivingYards: number(row.receiving_yards),
      receivingTDs: number(row.receiving_tds)
    })).sort((a, b) => Number(a.week) - Number(b.week));

    res.json({
      season,
      player: games[0].player,
      team: games[games.length - 1].team,
      games,
      source: "nflverse weekly player statistics"
    });

  } catch (error) {
    res.status(502).json({
      error: "Player statistics could not be loaded.",
      detail: error.message,
      note: "The season file may not be published yet. Try a completed season."
    });
  }
});

function number(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`NFL Statistics Model running on ${PORT}`);
});
