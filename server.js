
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
  return value === undefined || value === null
    ? ""
    : String(value);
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

function teamStatsURL(season) {
  return (
    "https://github.com/nflverse/nflverse-data/releases/download/" +
    `stats_team/stats_team_week_${season}.csv`
  );
}

function injuryURL(season) {
  return (
    "https://github.com/nflverse/nflverse-data/releases/download/" +
    `injuries/injuries_${season}.csv`
  );
}

function average(values) {
  const valid = values.filter(v =>
    v !== null && Number.isFinite(v)
  );

  if (!valid.length) return null;

  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function getTeamStats(row) {
  return {
    points: getNumber(row, "points"),
    totalYards: getNumber(row, "total_yards"),
    passingYards: getNumber(row, "passing_yards"),
    rushingYards: getNumber(row, "rushing_yards"),
    passingTDs: getNumber(row, "passing_tds"),
    rushingTDs: getNumber(row, "rushing_tds"),
    interceptions: getNumber(row, "passing_interceptions"),
    sacksSuffered: getNumber(row, "sacks_suffered"),
    turnovers: getNumber(row, "turnovers"),
    rushingAttempts: getNumber(row, "rushing_attempts", "carries"),
    passingAttempts: getNumber(row, "attempts")
  };
}

function summarizeTeam(rows) {
  const fields = [
    "points",
    "totalYards",
    "passingYards",
    "rushingYards",
    "passingTDs",
    "rushingTDs",
    "interceptions",
    "sacksSuffered",
    "turnovers",
    "rushingAttempts",
    "passingAttempts"
  ];

  const result = {
    games: rows.length
  };

  for (const field of fields) {
    result[field] = average(
      rows.map(row => row[field])
    );
  }

  return result;
}

function getInjuryRecord(row) {
  return {
    season: number(row.season),
    seasonType: cleanText(row.season_type),
    team: cleanText(row.team),
    week: number(row.week),
    playerId: cleanText(row.gsis_id),
    player: cleanText(row.full_name),
    position: cleanText(row.position),

    injury: cleanText(row.report_primary_injury),
    secondaryInjury: cleanText(row.report_secondary_injury),
    status: cleanText(row.report_status),

    practiceInjury: cleanText(row.practice_primary_injury),
    practiceSecondaryInjury: cleanText(row.practice_secondary_injury),
    practiceStatus: cleanText(row.practice_status),

    updated: cleanText(row.date_modified)
  };
}

function getSeasonAndWeek(req, res) {
  const season = Number(req.query.season || CURRENT_SEASON);
  const week = req.query.week
    ? Number(req.query.week)
    : null;

  if (!validSeason(season)) {
    res.status(400).json({
      error: "Choose a valid season."
    });
    return null;
  }

  if (
    week !== null &&
    (!Number.isInteger(week) || week < 1 || week > 25)
  ) {
    res.status(400).json({
      error: "Choose a valid week."
    });
    return null;
  }

  return { season, week };
}

// --------------------------------------------------
// HEALTH
// --------------------------------------------------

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
      "Position information",
      "Opponent defensive rankings",
      "Offensive-line participation",
      "Team pass-protection indicators",
      "Weekly injury reports",
      "Injury impact context"
    ]
  });
});

// --------------------------------------------------
// ESPN SCOREBOARD
// --------------------------------------------------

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

// --------------------------------------------------
// PLAYER STATISTICS
// --------------------------------------------------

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

    const player = playerNames[0];

    const playerRows = matches.filter(row =>
      cleanText(
        row.player_display_name || row.player_name
      ) === player
    );

    let snapRows = [];
    let snapAvailable = false;
    let snapNote = "";

    if (season >= 2012) {
      try {
        snapRows = await fetchCSV(snapURL(season));
        snapAvailable = true;
      } catch (_error) {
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

        carries: getNumber(row, "carries"),
        rushingYards: getNumber(row, "rushing_yards"),
        rushingTDs: getNumber(row, "rushing_tds"),
        rushingFirstDowns: getNumber(row, "rushing_first_downs"),
        rushingEPA: getNumber(row, "rushing_epa"),
        rushingFumbles: getNumber(row, "rushing_fumbles"),
        rushingFumblesLost: getNumber(row, "rushing_fumbles_lost"),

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

// --------------------------------------------------
// OPPONENT DEFENSIVE RANKINGS
// --------------------------------------------------

app.get("/api/opponent-defense", async (req, res) => {
  const params = getSeasonAndWeek(req, res);
  if (!params) return;

  const { season, week } = params;
  const requestedTeam = cleanText(req.query.team).toUpperCase();

  try {
    const rows = await fetchCSV(teamStatsURL(season));

    const games = rows.filter(row => {
      const rowWeek = number(row.week);

      return (
        (!week || rowWeek <= week) &&
        cleanText(row.season_type).toUpperCase() !== "PRE"
      );
    });

    const defenses = new Map();

    for (const row of games) {
      const defense = cleanText(row.opponent_team).toUpperCase();
      if (!defense) continue;

      if (!defenses.has(defense)) {
        defenses.set(defense, []);
      }

      const stats = getTeamStats(row);

      defenses.get(defense).push({
        week: number(row.week),
        opponent: cleanText(row.team),
        points: stats.points,
        totalYards: stats.totalYards,
        passingYards: stats.passingYards,
        rushingYards: stats.rushingYards,
        passingTDs: stats.passingTDs,
        rushingTDs: stats.rushingTDs,
        sacksAllowedByOpponent: stats.sacksSuffered,
        turnovers: stats.turnovers
      });
    }

    const rankings = [];

    for (const [team, teamGames] of defenses.entries()) {
      const summary = {
        team,
        games: teamGames.length,
        pointsAllowed: average(teamGames.map(g => g.points)),
        totalYardsAllowed: average(teamGames.map(g => g.totalYards)),
        passingYardsAllowed: average(teamGames.map(g => g.passingYards)),
        rushingYardsAllowed: average(teamGames.map(g => g.rushingYards)),
        passingTDsAllowed: average(teamGames.map(g => g.passingTDs)),
        rushingTDsAllowed: average(teamGames.map(g => g.rushingTDs)),
        sacksGenerated: average(
          teamGames.map(g => g.sacksAllowedByOpponent)
        ),
        turnoversGenerated: average(
          teamGames.map(g => g.turnovers)
        )
      };

      rankings.push(summary);
    }

    const rankFields = [
      "pointsAllowed",
      "totalYardsAllowed",
      "passingYardsAllowed",
      "rushingYardsAllowed",
      "passingTDsAllowed",
      "rushingTDsAllowed"
    ];

    for (const field of rankFields) {
      const sorted = rankings
        .filter(team => team[field] !== null)
        .sort((a, b) => a[field] - b[field]);

      sorted.forEach((team, index) => {
        team[field + "Rank"] = index + 1;
      });
    }

    const selected = requestedTeam
      ? rankings.find(team => team.team === requestedTeam)
      : null;

    res.json({
      season,
      throughWeek: week || "latest available",
      source: "nflverse weekly team statistics",
      rankingMethod:
        "Average opponent offensive production allowed per game. Lower allowed averages rank better.",
      teams: rankings.sort((a, b) =>
        (a.totalYardsAllowed ?? Infinity) -
        (b.totalYardsAllowed ?? Infinity)
      ),
      selectedTeam: selected || null,
      notes: [
        "Rankings use games available in the selected season.",
        "A selected week includes games through that week.",
        "These are descriptive team-level rankings, not individual player grades."
      ]
    });

  } catch (error) {
    res.status(502).json({
      error: "Could not load opponent defensive rankings.",
      detail: error.message
    });
  }
});

// --------------------------------------------------
// OFFENSIVE-LINE INTELLIGENCE
// --------------------------------------------------

app.get("/api/offensive-line", async (req, res) => {
  const params = getSeasonAndWeek(req, res);
  if (!params) return;

  const { season, week } = params;
  const team = cleanText(req.query.team).toUpperCase();

  const olPositions = new Set([
    "C", "G", "LG", "RG", "T", "LT", "RT",
    "OT", "OG", "OL", "G/T", "T/G"
  ]);

  try {
    const [snapRows, teamRows] = await Promise.all([
      fetchCSV(snapURL(season)),
      fetchCSV(teamStatsURL(season))
    ]);

    const lineRows = snapRows.filter(row => {
      const rowTeam = cleanText(row.team).toUpperCase();
      const rowPosition = cleanText(row.position).toUpperCase();
      const rowWeek = number(row.week);

      return (
        olPositions.has(rowPosition) &&
        (!team || rowTeam === team) &&
        (!week || rowWeek <= week)
      );
    });

    const players = new Map();

    for (const row of lineRows) {
      const name = cleanText(row.player);
      const key = `${name}|${row.team}`;

      if (!players.has(key)) {
        players.set(key, {
          player: name,
          team: cleanText(row.team),
          position: cleanText(row.position),
          games: 0,
          offensiveSnaps: [],
          offensiveSnapPct: []
        });
      }

      const player = players.get(key);
      player.games += 1;

      const snaps = number(row.offense_snaps);
      const pct = number(row.offense_pct);

      if (snaps !== null) player.offensiveSnaps.push(snaps);
      if (pct !== null) player.offensiveSnapPct.push(pct);
    }

    const playerResults = [...players.values()].map(player => ({
      player: player.player,
      team: player.team,
      position: player.position,
      games: player.games,
      averageOffensiveSnaps: average(player.offensiveSnaps),
      averageOffensiveSnapPct: average(player.offensiveSnapPct),
      totalOffensiveSnaps: player.offensiveSnaps.reduce(
        (sum, value) => sum + value,
        0
      )
    }));

    const teamGames = teamRows.filter(row => {
      const rowTeam = cleanText(row.team).toUpperCase();

      return (
        (!team || rowTeam === team) &&
        (!week || number(row.week) <= week) &&
        cleanText(row.season_type).toUpperCase() !== "PRE"
      );
    });

    const protectionGames = teamGames.map(row => {
      const stats = getTeamStats(row);

      return {
        week: number(row.week),
        team: cleanText(row.team),
        opponent: cleanText(row.opponent_team),
        sacksAllowed: stats.sacksSuffered,
        passingAttempts: stats.passingAttempts,
        rushingAttempts: stats.rushingAttempts,
        rushingYards: stats.rushingYards,
        passingYards: stats.passingYards
      };
    });

    const protectionSummary = {
      games: protectionGames.length,
      averageSacksAllowed: average(
        protectionGames.map(g => g.sacksAllowed)
      ),
      averagePassingAttempts: average(
        protectionGames.map(g => g.passingAttempts)
      ),
      averageRushingAttempts: average(
        protectionGames.map(g => g.rushingAttempts)
      ),
      averageRushingYards: average(
        protectionGames.map(g => g.rushingYards)
      ),
      averagePassingYards: average(
        protectionGames.map(g => g.passingYards)
      )
    };

    res.json({
      season,
      team: team || "all teams",
      throughWeek: week || "latest available",
      source: [
        "nflverse snap counts",
        "nflverse weekly team statistics"
      ],
      officialIndividualBlockingGradesAvailable: false,
      playerParticipation: playerResults.sort((a, b) =>
        (b.averageOffensiveSnapPct ?? -1) -
        (a.averageOffensiveSnapPct ?? -1)
      ),
      teamProtectionIndicators: protectionSummary,
      weeklyTeamPerformance: protectionGames,
      notes: [
        "Player snap counts measure participation, not blocking quality.",
        "Sacks allowed are a team-level pass-protection indicator.",
        "Rushing and passing production are team outcomes, not individual offensive-line grades.",
        "Official individual pass-blocking and run-blocking grades are not supplied by these free datasets."
      ]
    });

  } catch (error) {
    res.status(502).json({
      error: "Could not load offensive-line information.",
      detail: error.message,
      note: "Snap-count data is available from 2012 onward."
    });
  }
});

// --------------------------------------------------
// WEEKLY INJURY REPORTS
// --------------------------------------------------

app.get("/api/injuries", async (req, res) => {
  const params = getSeasonAndWeek(req, res);
  if (!params) return;

  const { season, week } = params;
  const team = cleanText(req.query.team).toUpperCase();
  const playerSearch = normalizeName(req.query.player);
  const statusSearch = cleanText(req.query.status).toLowerCase();

  try {
    const rows = await fetchCSV(injuryURL(season));

    let injuries = rows
      .filter(row => {
        const record = getInjuryRecord(row);

        return (
          (!week || record.week === week) &&
          (!team || record.team === team) &&
          (
            !playerSearch ||
            normalizeName(record.player).includes(playerSearch)
          ) &&
          (
            !statusSearch ||
            record.status.toLowerCase().includes(statusSearch) ||
            record.practiceStatus.toLowerCase().includes(statusSearch)
          )
        );
      })
      .map(getInjuryRecord)
      .sort((a, b) => {
        const weekDifference = (a.week || 0) - (b.week || 0);
        return weekDifference || a.player.localeCompare(b.player);
      });

    res.json({
      season,
      week: week || "all available weeks",
      team: team || "all teams",
      count: injuries.length,
      source: "nflverse weekly injury reports",
      injuries,
      notes: [
        "Reports are weekly records, not a continuously updated medical record.",
        "A player's report status applies to the listed week.",
        "Practice participation and game status are separate fields.",
        "An absent player record does not establish that a player is healthy."
      ]
    });

  } catch (error) {
    res.status(502).json({
      error: "Could not load injury reports.",
      detail: error.message,
      note: "Injury report data is available from 2009 onward."
    });
  }
});

// --------------------------------------------------
// INJURY IMPACT CONTEXT
// --------------------------------------------------

app.get("/api/injury-impact", async (req, res) => {
  const params = getSeasonAndWeek(req, res);
  if (!params) return;

  const { season, week } = params;
  const team = cleanText(req.query.team).toUpperCase();

  if (!team) {
    return res.status(400).json({
      error: "Enter a team abbreviation, such as PHI, KC, or BUF."
    });
  }

  try {
    const [injuryRows, playerRows, teamRows] = await Promise.all([
      fetchCSV(injuryURL(season)),
      fetchCSV(weeklyURL(season)),
      fetchCSV(teamStatsURL(season))
    ]);

    const injuries = injuryRows
      .filter(row =>
        cleanText(row.team).toUpperCase() === team &&
        (!week || number(row.week) === week)
      )
      .map(getInjuryRecord);

    const teamGames = teamRows
      .filter(row =>
        cleanText(row.team).toUpperCase() === team &&
        (!week || number(row.week) === week)
      )
      .map(row => ({
        week: number(row.week),
        opponent: cleanText(row.opponent_team),
        ...getTeamStats(row)
      }));

    const playerPerformance = injuries.map(injury => {
      const matchingRows = playerRows.filter(row => {
        const rowName = normalizeName(
          row.player_display_name || row.player_name
        );

        return (
          rowName === normalizeName(injury.player) &&
          cleanText(row.team).toUpperCase() === team &&
          number(row.week) === injury.week
        );
      });

      return {
        player: injury.player,
        playerId: injury.playerId,
        position: injury.position,
        week: injury.week,
        injury: injury.injury,
        status: injury.status,
        practiceStatus: injury.practiceStatus,
        recordedPlayerStats: matchingRows.map(row => ({
          passingYards: getNumber(row, "passing_yards"),
          passingTDs: getNumber(row, "passing_tds"),
          rushingYards: getNumber(row, "rushing_yards"),
          rushingTDs: getNumber(row, "rushing_tds"),
          receptions: getNumber(row, "receptions"),
          receivingYards: getNumber(row, "receiving_yards"),
          targets: getNumber(row, "targets")
        })),
        playerStatsAvailable: matchingRows.length > 0
      };
    });

    const weeklyContext = teamGames.map(game => {
      const weeklyInjuries = injuries.filter(
        injury => injury.week === game.week
      );

      return {
        ...game,
        injuryReportCounts: {
          total: weeklyInjuries.length,
          out: weeklyInjuries.filter(
            i => i.status.toLowerCase() === "out"
          ).length,
          doubtful: weeklyInjuries.filter(
            i => i.status.toLowerCase() === "doubtful"
          ).length,
          questionable: weeklyInjuries.filter(
            i => i.status.toLowerCase() === "questionable"
          ).length
        }
      };
    });

    res.json({
      season,
      team,
      week: week || "all available weeks",
      source: [
        "nflverse weekly injury reports",
        "nflverse weekly player statistics",
        "nflverse weekly team statistics"
      ],
      injuryReports: injuries,
      playerPerformance,
      weeklyTeamContext: weeklyContext,
      interpretation: {
        type: "descriptive association",
        statement:
          "This endpoint places weekly injury reports beside recorded player and team statistics. It does not establish that an injury caused a change in team performance."
      },
      notes: [
        "Player statistics are included only when a matching player-week row exists.",
        "No player statistics row does not prove that the player was inactive.",
        "Injury reports describe the listed week, not every later week.",
        "Team performance context is descriptive and should not be treated as a causal injury estimate."
      ]
    });

  } catch (error) {
    res.status(502).json({
      error: "Could not calculate injury impact context.",
      detail: error.message
    });
  }
});

// --------------------------------------------------
// FUTURE MATCHUPS + INJURY + OPPONENT CONTEXT
// --------------------------------------------------

app.get("/api/future-matchups", async (req, res) => {
  const season = Number(req.query.season || CURRENT_SEASON);
  const days = Number(req.query.days || 14);

  if (!validSeason(season)) {
    return res.status(400).json({
      error: "Choose a valid season."
    });
  }

  if (!Number.isInteger(days) || days < 1 || days > 21) {
    return res.status(400).json({
      error: "Choose a range between 1 and 21 days."
    });
  }

  try {
    const now = new Date();
    const end = new Date(now);
    end.setUTCDate(end.getUTCDate() + days);

    const dateCode = date =>
      date.toISOString().slice(0, 10).replace(/-/g, "");
const [injuryRows, teamRows] = await Promise.all([
  fetchCSV(injuryURL(season)),
  fetchCSV(teamStatsURL(season))
]);
    const dates = [];

for (let i = 0; i <= days; i++) {
  const date = new Date(now);
  date.setDate(date.getDate() + i);
  dates.push(dateCode(date));
}

const eventMap = new Map();

for (const date of dates) {
  const url =
    `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${date}&limit=1000`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`ESPN returned ${response.status} for ${date}`);
  }

  const data = await response.json();

  for (const event of (data.events || [])) {
    eventMap.set(event.id, event);
  }
}

const events = [...eventMap.values()];

    // Latest available injury report for each player and team.
    // The report date is retained so the frontend can show freshness.

    const latestInjuries = new Map();

    for (const row of injuryRows) {
      const injury = getInjuryRecord(row);

      if (!injury.team || !injury.player) continue;

      const key =
        `${injury.team}|${normalizeName(injury.player)}`;

      const previous = latestInjuries.get(key);

      const currentDate = injury.updated || "";
      const previousDate = previous?.updated || "";

      const isNewer =
        !previous ||
        currentDate > previousDate ||
        (
          currentDate === previousDate &&
          (injury.week || 0) > (previous.week || 0)
        );

      if (isNewer) {
        latestInjuries.set(key, injury);
      }
    }

    const injuryByTeam = {};

    for (const injury of latestInjuries.values()) {
      if (!injuryByTeam[injury.team]) {
        injuryByTeam[injury.team] = [];
      }

      injuryByTeam[injury.team].push({
        player: injury.player,
        position: injury.position,
        injury: injury.injury,
        secondaryInjury: injury.secondaryInjury,
        status: injury.status,
        practiceStatus: injury.practiceStatus,
        practiceInjury: injury.practiceInjury,
        updated: injury.updated,
        reportWeek: injury.week
      });
    }

    // Opponent defensive context:
    // Each row describes an offense playing against opponent_team.

    const defenseByTeam = {};

    for (const row of teamRows) {
      const defense = cleanText(row.opponent_team).toUpperCase();
      const seasonType = cleanText(row.season_type).toUpperCase();

      if (!defense || seasonType === "PRE") continue;

      if (!defenseByTeam[defense]) {
        defenseByTeam[defense] = [];
      }

      const stats = getTeamStats(row);

      defenseByTeam[defense].push({
        points: stats.points,
        totalYards: stats.totalYards,
        passingYards: stats.passingYards,
        rushingYards: stats.rushingYards,
        passingTDs: stats.passingTDs,
        rushingTDs: stats.rushingTDs,
        sacksSuffered: stats.sacksSuffered,
        turnovers: stats.turnovers
      });
    }

    function defenseSummary(team) {
      const games = defenseByTeam[team] || [];

      return {
        games: games.length,
        pointsAllowed: average(games.map(g => g.points)),
        totalYardsAllowed: average(games.map(g => g.totalYards)),
        passingYardsAllowed: average(games.map(g => g.passingYards)),
        rushingYardsAllowed: average(games.map(g => g.rushingYards)),
        passingTDsAllowed: average(games.map(g => g.passingTDs)),
        rushingTDsAllowed: average(games.map(g => g.rushingTDs)),
        sacksGenerated: average(games.map(g => g.sacksSuffered)),
        turnoversGenerated: average(games.map(g => g.turnovers))
      };
    }

    const matchups = events.map(event => {
      const competition = event.competitions?.[0];
      const competitors = competition?.competitors || [];

      const home = competitors.find(
        item => item.homeAway === "home"
      );

      const away = competitors.find(
        item => item.homeAway === "away"
      );

      if (!home || !away) return null;

      const homeTeam =
        cleanText(home.team?.abbreviation).toUpperCase();

      const awayTeam =
        cleanText(away.team?.abbreviation).toUpperCase();

      return {
        eventId: event.id,
        date: event.date || null,
        name: event.name || "",
        status: event.status?.type?.description || "",
        shortStatus: event.status?.type?.shortDetail || "",
        venue: competition.venue?.fullName || "",
        home: {
          team: homeTeam,
          name: home.team?.displayName || homeTeam,
          record: home.records?.[0]?.summary || null,
          injuries: injuryByTeam[homeTeam] || [],
          opponentDefense: defenseSummary(awayTeam)
        },
        away: {
          team: awayTeam,
          name: away.team?.displayName || awayTeam,
          record: away.records?.[0]?.summary || null,
          injuries: injuryByTeam[awayTeam] || [],
          opponentDefense: defenseSummary(homeTeam)
        }
      };
    }).filter(Boolean);

    res.json({
      season,
      daysAhead: days,
      dateRange: {
  start: dates[0],
  end: dates[dates.length - 1]
},
      },
      matchups,
      count: matchups.length,
      sources: [
        "ESPN NFL scoreboard",
        "nflverse weekly injury reports",
        "nflverse weekly team statistics"
      ],
      notes: [
        "Upcoming games are supplied by ESPN.",
        "Injury records show the latest available report for each player in the selected season.",
        "Injury reports may be outdated. Always check the report date and week.",
        "A missing injury report does not establish that a player is healthy.",
        "Opponent defensive averages use available historical team statistics.",
        "Defensive averages are descriptive and do not guarantee future performance."
      ]
    });

  } catch (error) {
    res.status(502).json({
      error: "Could not load future matchup context.",
      detail: error.message
    });
  }
});

// --------------------------------------------------
// FRONTEND FALLBACK
// --------------------------------------------------

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`NFL Statistics Model running on ${PORT}`);
});
