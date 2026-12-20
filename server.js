
const express = require("express");
const path = require("path");
const { parse } = require("csv-parse/sync");

const app = express();
const PORT = process.env.PORT || 3000;
const CURRENT_SEASON = Number(
  process.env.NFL_SEASON || new Date().getFullYear()
);

app.use(express.static(path.join(__dirname, "public")));

const cache = new Map();
const CACHE_TIME = 15 * 60 * 1000;

async function fetchCSV(url) {
  const cached = cache.get(url);

  if (cached && Date.now() - cached.time < CACHE_TIME) {
    return cached.rows;
  }

  const response = await fetch(url, {
    headers: {
      "User-Agent": "NFL-Statistics-Model/2.0"
    }
  });

  if (!response.ok) {
    throw new Error(`Source returned ${response.status}`);
  }

  const csv = await response.text();

  const rows = parse(csv, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true
  });

  cache.set(url, {
    time: Date.now(),
    rows
  });

  return rows;
}

function number(value) {
  if (
    value === null ||
    value === undefined ||
    String(value).trim() === ""
  ) {
    return null;
  }

  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function getNumber(row, ...keys) {
  for (const key of keys) {
    if (
      row[key] !== undefined &&
      row[key] !== null &&
      String(row[key]).trim() !== ""
    ) {
      return number(row[key]);
    }
  }

  return null;
}

function cleanText(value) {
  return value === undefined || value === null ? "" : String(value);
}

function normalizeName(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function validSeason(value) {
  return Number.isInteger(value) &&
    value >= 1999 &&
    value <= CURRENT_SEASON;
}

function weeklyURL(season) {
  return (
    "https://github.com/nflverse/nflverse-data/releases/download/" +
    `stats_player/stats_player_week_${season}.csv`
  );
}

function snapURL(season) {
  return (
    "https://github.com/nflverse/nflverse-data/releases/download/" +
    `snap_counts/snap_counts_${season}.csv`
  );
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    app: "NFL Statistics Model",
    season: CURRENT_SEASON,
    features: [
      "Player weekly statistics",
      "Offensive statistics",
      "Defensive statistics",
      "Kicking and return statistics",
      "Player snap counts",
      "Position information"
    ]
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
  const searchName = String(req.query.name || "").trim();
  const search = searchName.toLowerCase();
  const season = Number(req.query.season || CURRENT_SEASON);

  if (!search) {
    return res.status(400).json({
      error: "Enter a player name."
    });
  }

  if (!validSeason(season)) {
    return res.status(400).json({
      error: "Choose a valid season."
    });
  }

  try {
    const rows = await fetchCSV(weeklyURL(season));

    const matches = rows.filter(row => {
      const name = cleanText(
        row.player_display_name || row.player_name
      ).toLowerCase();

      return name.includes(search);
    });

    if (!matches.length) {
      return res.json({
        season,
        player: searchName,
        games: [],
        message: "No matching player rows found."
      });
    }

    const playerNames = [
      ...new Set(
        matches.map(row =>
          cleanText(row.player_display_name || row.player_name)
        )
      )
    ];

    // Return matching players separately so similar names
    // can be selected in the page.
    const player = playerNames[0];

    const playerRows = matches.filter(row =>
      cleanText(
        row.player_display_name || row.player_name
      ) === player
    );

    let snapRows = [];
    let snapAvailable = false;
    let snapNote = "";

    // Snap counts are available from 2012 onward.
    if (season >= 2012) {
      try {
        snapRows = await fetchCSV(snapURL(season));
        snapAvailable = true;
      } catch (error) {
        snapNote = "Snap count data is not currently available.";
      }
    } else {
      snapNote = "Snap count data begins in 2012.";
    }

    const games = playerRows.map(row => {
      const name = cleanText(
        row.player_display_name || row.player_name
      );

      const team = cleanText(row.team || row.recent_team);
      const opponent = cleanText(row.opponent_team || row.opponent);
      const week = number(row.week);

      const matchingSnap = snapRows.find(snap =>
        normalizeName(snap.player) === normalizeName(name) &&
        Number(snap.week) === week &&
        cleanText(snap.team) === team
      );

      return {
        player: name,
        playerId: cleanText(row.player_id),
        position: cleanText(row.position),
        positionGroup: cleanText(row.position_group),
        headshot: cleanText(row.headshot_url),

        team,
        opponent,
        week,
        season: number(row.season) || season,
        seasonType: cleanText(row.season_type),
        gameId: cleanText(row.game_id),

        // Passing
        completions: getNumber(row, "completions"),
        attempts: getNumber(row, "attempts"),
        passingYards: getNumber(row, "passing_yards"),
        passingTDs: getNumber(row, "passing_tds"),
        interceptions: getNumber(
          row,
          "passing_interceptions",
          "interceptions"
        ),
        sacksTaken: getNumber(
          row,
          "sacks_suffered",
          "sacks"
        ),
        sackYardsLost: getNumber(
          row,
          "sack_yards_lost",
          "sack_yards"
        ),
        passingAirYards: getNumber(row, "passing_air_yards"),
        passingYardsAfterCatch: getNumber(
          row,
          "passing_yards_after_catch"
        ),
        passingFirstDowns: getNumber(row, "passing_first_downs"),
        passingEPA: getNumber(row, "passing_epa"),
        passingCPOE: getNumber(row, "passing_cpoe"),

        // Rushing
        carries: getNumber(row, "carries"),
        rushingYards: getNumber(row, "rushing_yards"),
        rushingTDs: getNumber(row, "rushing_tds"),
        rushingFirstDowns: getNumber(row, "rushing_first_downs"),
        rushingEPA: getNumber(row, "rushing_epa"),
        rushingFumbles: getNumber(row, "rushing_fumbles"),
        rushingFumblesLost: getNumber(row, "rushing_fumbles_lost"),

        // Receiving
        receptions: getNumber(row, "receptions"),
        targets: getNumber(row, "targets"),
        receivingYards: getNumber(row, "receiving_yards"),
        receivingTDs: getNumber(row, "receiving_tds"),
        receivingAirYards: getNumber(row, "receiving_air_yards"),
        receivingYardsAfterCatch: getNumber(
          row,
          "receiving_yards_after_catch"
        ),
        receivingFirstDowns: getNumber(row, "receiving_first_downs"),
        receivingEPA: getNumber(row, "receiving_epa"),
        targetShare: getNumber(row, "target_share"),
        airYardsShare: getNumber(row, "air_yards_share"),
        racr: getNumber(row, "racr"),
        wopr: getNumber(row, "wopr"),

        // Defensive
        soloTackles: getNumber(row, "def_tackles_solo"),
        assistedTackles: getNumber(row, "def_tackle_assists"),
        tacklesWithAssist: getNumber(row, "def_tackles_with_assist"),
        tacklesForLoss: getNumber(row, "def_tackles_for_loss"),
        tacklesForLossYards: getNumber(
          row,
          "def_tackles_for_loss_yards"
        ),
        forcedFumbles: getNumber(row, "def_fumbles_forced"),
        defensiveSacks: getNumber(row, "def_sacks"),
        defensiveSackYards: getNumber(row, "def_sack_yards"),
        quarterbackHits: getNumber(row, "def_qb_hits"),
        defensiveInterceptions: getNumber(row, "def_interceptions"),
        interceptionReturnYards: getNumber(
          row,
          "def_interception_yards"
        ),
        passesDefended: getNumber(row, "def_pass_defended"),
        defensiveTDs: getNumber(row, "def_tds"),
        defensiveFumbles: getNumber(row, "def_fumbles"),
        defensiveSafeties: getNumber(
          row,
          "def_safeties",
          "def_safety"
        ),

        // Kicking and special teams
        fieldGoalsMade: getNumber(row, "fg_made"),
        fieldGoalsAttempted: getNumber(row, "fg_att"),
        extraPointsMade: getNumber(row, "pat_made"),
        extraPointsAttempted: getNumber(row, "pat_att"),
        punts: getNumber(row, "punt_attempts", "punt_att"),
        puntYards: getNumber(row, "punt_yards"),
        puntReturns: getNumber(row, "punt_returns"),
        puntReturnYards: getNumber(row, "punt_return_yards"),
        kickoffReturns: getNumber(row, "kickoff_returns"),
        kickoffReturnYards: getNumber(row, "kickoff_return_yards"),
        specialTeamsTDs: getNumber(row, "special_teams_tds"),

        // Participation / snap counts
        offensiveSnaps: matchingSnap
          ? number(matchingSnap.offense_snaps)
          : null,
        offensiveSnapPct: matchingSnap
          ? number(matchingSnap.offense_pct)
          : null,
        defensiveSnaps: matchingSnap
          ? number(matchingSnap.defense_snaps)
          : null,
        defensiveSnapPct: matchingSnap
          ? number(matchingSnap.defense_pct)
          : null,
        specialTeamsSnaps: matchingSnap
          ? number(matchingSnap.st_snaps)
          : null,
        specialTeamsSnapPct: matchingSnap
          ? number(matchingSnap.st_pct)
          : null
      };
    }).sort((a, b) => Number(a.week) - Number(b.week));

    const latest = games[games.length - 1];

    res.json({
      season,
      player,
      team: latest.team,
      position: latest.position,
      positionGroup: latest.positionGroup,
      headshot: latest.headshot,
      games,
      snapCountsAvailable: snapAvailable,
      snapNote,
      source: "nflverse weekly player statistics",
      snapSource: snapAvailable
        ? "nflverse / Pro Football Reference snap counts"
        : null,
      notes: [
        "Missing values are returned as null, not zero.",
        "Offensive-line snap counts measure participation, not blocking grades.",
        "Advanced statistics are shown only when supplied by the source."
      ]
    });

  } catch (error) {
    res.status(502).json({
      error: "Player statistics could not be loaded.",
      detail: error.message,
      note: "Try a completed season if the selected season file is unavailable."
    });
  }
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`NFL Statistics Model running on ${PORT}`);
});
