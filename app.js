const STORE_KEY = "book-cricket-match-v2";

const DEFAULT_CONFIG = {
  mode: "ai",
  overs: 1,
  wickets: 3,
  players: [
    { name: "You", type: "human" },
    { name: "BookBot", type: "ai" },
  ],
};

let aiTimer = null;
let uiLocked = false;

function getPage() {
  return document.body.dataset.page;
}

function $(selector) {
  return document.querySelector(selector);
}

function $all(selector) {
  return Array.from(document.querySelectorAll(selector));
}

function cleanName(value, fallback) {
  const clean = String(value || "").trim().replace(/\s+/g, " ");
  return clean || fallback;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function loadState() {
  try {
    const stored = localStorage.getItem(STORE_KEY);
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

function saveState(state) {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

function clearState() {
  localStorage.removeItem(STORE_KEY);
}

function go(page) {
  window.location.href = page;
}

function totalBalls(state) {
  return Number(state.overs) * 6;
}

function formatOvers(balls) {
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

function scoreText(inning) {
  return inning ? `${inning.score}/${inning.wickets}` : "0/0";
}

function ballsLeft(state, inning) {
  return Math.max(0, totalBalls(state) - inning.balls);
}

function target(state) {
  return state.innings?.[0] ? state.innings[0].score + 1 : null;
}

function activeInning(state) {
  return state.innings?.[state.currentInnings] || null;
}

function currentPlayer(state) {
  const inning = activeInning(state);
  return inning ? state.players[inning.teamIndex] : null;
}

function inningForTeam(state, teamIndex) {
  return state.innings?.find((inning) => inning.teamIndex === teamIndex) || null;
}

function randomInteger(maxExclusive) {
  const cryptoSource = globalThis.crypto || globalThis.window?.crypto;
  if (cryptoSource?.getRandomValues && typeof Uint32Array !== "undefined") {
    const range = 0x100000000;
    const limit = Math.floor(range / maxExclusive) * maxExclusive;
    const buffer = new Uint32Array(1);
    let value = range;

    while (value >= limit) {
      cryptoSource.getRandomValues(buffer);
      value = buffer[0];
    }

    return value % maxExclusive;
  }

  return Math.floor(Math.random() * maxExclusive);
}

function pageForDigit(digit) {
  if (digit === 0) return (randomInteger(99) + 1) * 10;
  return digit + randomInteger(100) * 10;
}

function openBookPage() {
  const digit = randomInteger(10);
  return {
    page: pageForDigit(digit),
    digit,
  };
}

function outcomeForDigit(digit) {
  if (digit === 0) {
    return {
      kind: "out",
      className: "out",
      title: "OUT",
      label: "Out",
      chip: "W",
      runs: 0,
      isWicket: true,
    };
  }

  if (digit === 5) {
    return {
      kind: "catch",
      className: "catch",
      title: "CATCH OUT",
      label: "Catch out",
      chip: "C",
      runs: 0,
      isWicket: true,
    };
  }

  if (digit >= 7) {
    return {
      kind: "dot",
      className: "dot",
      title: "DOT BALL",
      label: "Dot ball",
      chip: ".",
      runs: 0,
      isWicket: false,
    };
  }

  return {
    kind: digit === 6 ? "six" : "runs",
    className: digit === 6 ? "six" : "runs",
    title: digit === 6 ? "SIX" : `${digit} RUN${digit === 1 ? "" : "S"}`,
    label: `${digit} run${digit === 1 ? "" : "s"}`,
    chip: String(digit),
    runs: digit,
    isWicket: false,
  };
}

function winVerb(name) {
  return name.trim().toLowerCase() === "you" ? "win" : "wins";
}

function addFeed(state, text, kind = "system") {
  state.feed.unshift({
    text,
    kind,
    time: new Date().toISOString(),
  });
  state.feed = state.feed.slice(0, 30);
}

function createMatch(config) {
  const state = {
    version: 2,
    phase: "toss",
    mode: config.mode,
    overs: Number(config.overs),
    wickets: Number(config.wickets),
    players: config.players,
    toss: null,
    battingOrder: [],
    currentInnings: 0,
    innings: [],
    lastEvent: null,
    result: null,
    feed: [],
    aiPaused: false,
    createdAt: new Date().toISOString(),
  };

  addFeed(state, `${config.players[0].name} and ${config.players[1].name} are ready for ${state.overs} over${state.overs === 1 ? "" : "s"}.`);
  return state;
}

function startInningsFromDecision(state, decision) {
  const winner = state.toss.winner;
  const loser = winner === 0 ? 1 : 0;
  state.toss.decision = decision;
  state.battingOrder = decision === "bat" ? [winner, loser] : [loser, winner];
  state.currentInnings = 0;
  state.phase = "match";
  state.innings = state.battingOrder.map((teamIndex) => ({
    teamIndex,
    score: 0,
    wickets: 0,
    balls: 0,
    closed: false,
    closingReason: "",
    events: [],
  }));
  state.lastEvent = null;
  state.result = null;
  addFeed(state, `${state.players[state.battingOrder[0]].name} will bat first.`, "system");
}

function resolveResult(state) {
  const first = state.innings[0];
  const second = state.innings[1];
  const firstPlayer = state.players[first.teamIndex];
  const secondPlayer = state.players[second.teamIndex];

  if (second.score >= first.score + 1) {
    const wicketsRemaining = state.wickets - second.wickets;
    return {
      winnerIndex: second.teamIndex,
      title: `${secondPlayer.name} ${winVerb(secondPlayer.name)}`,
      detail: `Won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? "" : "s"}.`,
    };
  }

  if (first.score > second.score) {
    const margin = first.score - second.score;
    return {
      winnerIndex: first.teamIndex,
      title: `${firstPlayer.name} ${winVerb(firstPlayer.name)}`,
      detail: `Won by ${margin} run${margin === 1 ? "" : "s"}.`,
    };
  }

  return {
    winnerIndex: null,
    title: "Match tied",
    detail: "Nothing between the two innings.",
  };
}

function closeInning(state, inning, reason) {
  inning.closed = true;
  inning.closingReason = reason;

  if (state.currentInnings === 0) {
    state.currentInnings = 1;
    state.phase = "inningsBreak";
    addFeed(state, `${state.players[activeInning(state).teamIndex].name} need ${target(state)} to win.`, "system");
    return;
  }

  state.phase = "result";
  state.result = resolveResult(state);
  addFeed(state, `${state.result.title}. ${state.result.detail}`, "system");
}

function applyFlip(state) {
  const inning = activeInning(state);
  const batter = currentPlayer(state);
  if (!inning || !batter || state.phase !== "match") return null;

  const { page, digit } = openBookPage();
  const outcome = outcomeForDigit(digit);
  const event = {
    ...outcome,
    page,
    digit,
    ball: inning.balls + 1,
    over: formatOvers(inning.balls + 1),
    teamIndex: inning.teamIndex,
    playerName: batter.name,
    createdAt: new Date().toISOString(),
  };

  inning.balls += 1;
  inning.score += outcome.runs;
  if (outcome.isWicket) inning.wickets += 1;
  inning.events.push(event);
  state.lastEvent = event;

  addFeed(state, `${batter.name}: page ${page}, digit ${digit}. ${outcome.label}.`, outcome.className);

  if (state.currentInnings === 1 && inning.score >= target(state)) {
    closeInning(state, inning, "target");
    return event;
  }

  if (inning.wickets >= state.wickets) {
    closeInning(state, inning, "wickets");
    return event;
  }

  if (inning.balls >= totalBalls(state)) {
    closeInning(state, inning, "overs");
    return event;
  }

  return event;
}

function inningsEvents(state) {
  return (state.innings || [])
    .flatMap((inning) => inning.events)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function renderEventList(container, state, limit = 12) {
  if (!container) return;
  const events = inningsEvents(state).slice(0, limit);
  const feedItems = state.feed || [];

  if (!events.length && !feedItems.length) {
    container.innerHTML = "<li class=\"system\">No pages opened yet.</li>";
    return;
  }

  const eventHtml = events
    .map((event) => `
      <li class="${escapeHtml(event.className)}">
        <strong>${escapeHtml(event.chip)}</strong>
        <span>${escapeHtml(event.playerName)} opened page ${event.page}. Digit ${event.digit}: ${escapeHtml(event.label)}.</span>
      </li>
    `)
    .join("");

  const feedHtml = feedItems
    .slice(0, Math.max(0, limit - events.length))
    .map((item) => `<li class="${escapeHtml(item.kind)}"><strong>-</strong><span>${escapeHtml(item.text)}</span></li>`)
    .join("");

  container.innerHTML = eventHtml + feedHtml;
}

function renderScoreCards(state, prefix) {
  state.players.forEach((player, index) => {
    const inning = inningForTeam(state, index);
    const name = $(`#${prefix}Name${index}`);
    const score = $(`#${prefix}Score${index}`) || $(`#${prefix}Value${index}`);
    const meta = $(`#${prefix}Meta${index}`);
    const card = $(`#${prefix}Card${index}`);
    const batting = activeInning(state)?.teamIndex === index && state.phase === "match";

    if (name) name.textContent = player.name;
    if (score) score.textContent = scoreText(inning);
    if (meta) meta.textContent = inning ? `${formatOvers(inning.balls)} overs` : "yet to bat";
    if (card) card.classList.toggle("batting", batting);
  });
}

function initSetup() {
  const previous = loadState();
  const config = {
    mode: previous?.mode || DEFAULT_CONFIG.mode,
    overs: previous?.overs || DEFAULT_CONFIG.overs,
    wickets: previous?.wickets || DEFAULT_CONFIG.wickets,
    players: previous?.players || DEFAULT_CONFIG.players,
  };

  const playerOne = $("#playerOneName");
  const playerTwo = $("#playerTwoName");
  const continueMatch = $("#continueMatch");

  playerOne.value = config.players[0].name;
  playerTwo.value = config.players[1].name;

  function updateSetupUi() {
    $all("[data-mode-choice]").forEach((button) => {
      const active = button.dataset.modeChoice === config.mode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });

    $all("[data-overs-choice]").forEach((button) => {
      const active = Number(button.dataset.oversChoice) === Number(config.overs);
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });

    $all("[data-wickets-choice]").forEach((button) => {
      const active = Number(button.dataset.wicketsChoice) === Number(config.wickets);
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });

    $("#playerOneLabel").textContent = config.mode === "ai" ? "Your name" : "Player 1";
    $("#playerTwoLabel").textContent = config.mode === "ai" ? "AI name" : "Player 2";
    continueMatch.classList.toggle("hidden", !previous || previous.phase === "result");
  }

  $all("[data-mode-choice]").forEach((button) => {
    button.addEventListener("click", () => {
      config.mode = button.dataset.modeChoice;
      if (config.mode === "ai") {
        if (playerOne.value === "Player 1") playerOne.value = "You";
        playerTwo.value = "BookBot";
      } else {
        if (playerOne.value === "You") playerOne.value = "Player 1";
        playerTwo.value = "Player 2";
      }
      updateSetupUi();
    });
  });

  $all("[data-overs-choice]").forEach((button) => {
    button.addEventListener("click", () => {
      config.overs = Number(button.dataset.oversChoice);
      updateSetupUi();
    });
  });

  $all("[data-wickets-choice]").forEach((button) => {
    button.addEventListener("click", () => {
      config.wickets = Number(button.dataset.wicketsChoice);
      updateSetupUi();
    });
  });

  $("#setupForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const players = [
      { name: cleanName(playerOne.value, config.mode === "ai" ? "You" : "Player 1"), type: "human" },
      { name: cleanName(playerTwo.value, config.mode === "ai" ? "BookBot" : "Player 2"), type: config.mode === "ai" ? "ai" : "human" },
    ];
    saveState(createMatch({ ...config, players }));
    go("toss.html");
  });

  continueMatch.addEventListener("click", () => {
    if (!previous) return;
    if (previous.phase === "toss" || previous.phase === "decision") go("toss.html");
    else if (previous.phase === "result") go("result.html");
    else go("match.html");
  });

  updateSetupUi();
}

function initToss() {
  const state = loadState();
  if (!state) {
    go("index.html");
    return;
  }

  if (state.phase === "match" || state.phase === "inningsBreak") {
    go("match.html");
    return;
  }

  if (state.phase === "result") {
    go("result.html");
    return;
  }

  function renderToss() {
    $("#callerName").textContent = state.players[0].name;
    $("#summaryMode").textContent = state.mode === "ai" ? "vs AI" : "2 players";
    $("#summaryTeams").textContent = `${state.players[0].name} v ${state.players[1].name}`;
    $("#summaryOvers").textContent = `${state.overs}`;
    $("#summaryWickets").textContent = `${state.wickets}`;

    const hasToss = Boolean(state.toss);
    const tossPage = hasToss ? state.toss.page ?? state.toss.outcome : "?";
    const tossDigit = hasToss ? state.toss.digit ?? state.toss.outcome : "?";
    const tossParity = hasToss
      ? state.toss.parity ?? (Number(tossDigit) % 2 === 0 ? "even" : "odd")
      : "";
    const tossPick = hasToss ? String(state.toss.pick) : "?";

    $("#tossCall").textContent = hasToss ? tossPick.toUpperCase() : "?";
    $("#tossResult").textContent = tossPage;
    $("#tossParity").textContent = hasToss ? `Last digit ${tossDigit}: ${tossParity}` : "Last digit decides";
    $("#tossBook").classList.toggle("reveal", hasToss);
    $("#tossOptions").classList.toggle("hidden", hasToss);
    $("#decisionPanel").classList.toggle("hidden", !hasToss || state.players[state.toss.winner].type === "ai");

    if (hasToss) {
      const winner = state.players[state.toss.winner];
      $("#tossTitle").textContent = `${winner.name} won the toss`;
      $("#tossSubtitle").textContent = `${state.players[0].name} called ${tossPick}. Page ${tossPage} ends in ${tossDigit}.`;
      $("#decisionTitle").textContent = `${winner.name}, choose your innings.`;
    }
  }

  function aiDecision() {
    if (!state.toss || state.players[state.toss.winner].type !== "ai") return;
    const decision = randomInteger(100) < 62 ? "field" : "bat";
    addFeed(state, `${state.players[state.toss.winner].name} chose to ${decision}.`, "system");
    startInningsFromDecision(state, decision);
    saveState(state);
    window.setTimeout(() => go("match.html"), 650);
  }

  $all("[data-toss-pick]").forEach((button) => {
    button.addEventListener("click", () => {
      if (state.toss) return;
      const pick = button.dataset.tossPick;
      const { page: openedPage, digit } = openBookPage();
      const parity = digit % 2 === 0 ? "even" : "odd";
      const winner = parity === pick ? 0 : 1;
      state.toss = { caller: 0, pick, page: openedPage, digit, parity, winner, decision: null };
      state.phase = "decision";
      addFeed(state, `${state.players[0].name} called ${pick}. Page ${openedPage} ended in ${digit}: ${parity}.`, "system");
      saveState(state);
      renderToss();
      if (state.players[winner].type === "ai") window.setTimeout(aiDecision, 900);
    });
  });

  $all("[data-decision]").forEach((button) => {
    button.addEventListener("click", () => {
      startInningsFromDecision(state, button.dataset.decision);
      saveState(state);
      go("match.html");
    });
  });

  renderToss();
  if (state.toss && state.players[state.toss.winner].type === "ai") window.setTimeout(aiDecision, 500);
}

function renderMatch(state) {
  if (!state.innings?.length) return;

  renderScoreCards(state, "score");

  const inning = activeInning(state);
  const batter = currentPlayer(state);
  const firstInnings = state.currentInnings === 0;
  const chaseTarget = target(state);
  const need = !firstInnings && inning ? Math.max(0, chaseTarget - inning.score) : "--";
  const currentOverBall = inning ? inning.balls % 6 : 0;
  const overStart = inning && inning.balls > 0 ? inning.balls - (currentOverBall || 6) : 0;
  const overEvents = inning?.events.slice(overStart, overStart + 6) || [];

  $("#matchPhase").textContent = state.phase === "inningsBreak"
    ? "Innings break"
    : firstInnings
      ? "First innings"
      : "Chase";
  $("#liveTitle").textContent = state.phase === "inningsBreak"
    ? `${state.players[inning.teamIndex].name} need ${chaseTarget}`
    : `${batter.name} batting`;
  $("#targetChip").textContent = firstInnings ? `${state.overs} over${state.overs === 1 ? "" : "s"}` : `Target ${chaseTarget}`;

  $("#battingName").textContent = batter.name;
  $("#activeScore").textContent = scoreText(inning);
  $("#activeOvers").textContent = formatOvers(inning.balls);
  $("#activeNeed").textContent = need;
  $("#activeLeft").textContent = `${ballsLeft(state, inning)} ball${ballsLeft(state, inning) === 1 ? "" : "s"}`;
  $("#overLabel").textContent = `${formatOvers(inning.balls)} / ${state.overs}.0`;

  $("#overTrack").innerHTML = Array.from({ length: 6 }, (_, index) => {
    const event = overEvents[index];
    const current = index < currentOverBall || (currentOverBall === 0 && inning.balls > 0);
    const label = event ? event.chip : "";
    return `<span class="${event ? escapeHtml(event.className) : current ? "used" : ""}">${escapeHtml(label)}</span>`;
  }).join("");

  const flipButton = $("#flipButton");
  const startChaseButton = $("#startChaseButton");
  const pauseAiButton = $("#pauseAiButton");
  const simulateAiButton = $("#simulateAiButton");
  const replayButton = $("#replayButton");
  const aiBatting = batter.type === "ai" && state.phase === "match";

  flipButton.classList.toggle("hidden", state.phase !== "match");
  startChaseButton.classList.toggle("hidden", state.phase !== "inningsBreak");
  pauseAiButton.classList.toggle("hidden", !aiBatting);
  simulateAiButton?.classList.toggle("hidden", !aiBatting);
  replayButton?.classList.toggle("hidden", !state.lastEvent);
  pauseAiButton.textContent = state.aiPaused ? "Resume AI" : "Pause AI";
  if (simulateAiButton) simulateAiButton.disabled = uiLocked;
  flipButton.disabled = uiLocked || aiBatting;
  flipButton.childNodes[0].textContent = aiBatting ? "AI Opening " : `Open Book `;

  if (state.lastEvent) {
    updateOutcomeCopy(state.lastEvent);
  } else {
    const animatedPage = $("#animatedPageNumber");
    if (animatedPage) animatedPage.textContent = "--";
  }

  renderEventList($("#eventList"), state, 6);
}

function updateOutcomeCopy(event) {
  const animatedPage = $("#animatedPageNumber");
  if (animatedPage) animatedPage.textContent = String(event.page);
  $("#eventPage").textContent = `Page ${event.page} - digit ${event.digit}`;
  $("#eventTitle").textContent = event.title;
  $("#eventDetail").textContent = event.kind === "catch"
    ? "5 means catch out."
    : event.kind === "out"
      ? "0 means out."
      : event.kind === "dot"
        ? "7, 8, or 9 means no run."
        : `${event.playerName} adds ${event.runs}.`;
}

function playOutcomeAnimation(event) {
  const panel = $("#outcomeAnim");
  updateOutcomeCopy(event);
  panel.className = "outcome-anim";
  void panel.offsetWidth;
  panel.classList.add("play", event.className, `shot-${event.digit}`);
}

function scheduleAi(state) {
  window.clearTimeout(aiTimer);
  const batter = currentPlayer(state);
  if (state.phase !== "match" || !batter || batter.type !== "ai" || state.aiPaused) return;

  aiTimer = window.setTimeout(() => {
    if (state.aiPaused || state.phase !== "match") return;
    runFlip(state);
  }, 1200);
}

function runFlip(state) {
  if (uiLocked) return;
  uiLocked = true;
  const event = applyFlip(state);
  saveState(state);
  renderMatch(state);
  if (event) playOutcomeAnimation(event);

  window.setTimeout(() => {
    uiLocked = false;
    if (state.phase === "result") {
      go("result.html");
      return;
    }
    renderMatch(state);
    scheduleAi(state);
  }, 1900);
}

function simulateAiInnings(state) {
  if (uiLocked || state.phase !== "match") return;
  const inning = activeInning(state);
  const batter = currentPlayer(state);
  if (!inning || !batter || batter.type !== "ai") return;

  window.clearTimeout(aiTimer);
  uiLocked = true;

  const teamIndex = inning.teamIndex;
  let simulatedBalls = 0;
  let lastEvent = null;
  const guard = totalBalls(state) + Number(state.wickets) + 12;

  while (
    state.phase === "match"
    && currentPlayer(state)?.type === "ai"
    && activeInning(state)?.teamIndex === teamIndex
    && simulatedBalls < guard
  ) {
    lastEvent = applyFlip(state);
    if (!lastEvent) break;
    simulatedBalls += 1;
  }

  state.aiPaused = false;
  if (simulatedBalls > 0) {
    addFeed(
      state,
      `${state.players[teamIndex].name}'s remaining ${simulatedBalls} ball${simulatedBalls === 1 ? "" : "s"} simulated.`,
      "system",
    );
  }

  saveState(state);
  uiLocked = false;
  renderMatch(state);
  if (lastEvent) playOutcomeAnimation(lastEvent);

  if (state.phase === "result") {
    window.setTimeout(() => go("result.html"), 800);
  } else {
    scheduleAi(state);
  }
}

function initMatch() {
  const state = loadState();
  if (!state) {
    go("index.html");
    return;
  }

  if (state.phase === "toss" || state.phase === "decision") {
    go("toss.html");
    return;
  }

  if (state.phase === "result") {
    go("result.html");
    return;
  }

  $("#flipButton").addEventListener("click", () => runFlip(state));
  $("#startChaseButton").addEventListener("click", () => {
    state.phase = "match";
    state.lastEvent = null;
    addFeed(state, `${currentPlayer(state).name} started the chase.`, "system");
    saveState(state);
    renderMatch(state);
    scheduleAi(state);
  });
  $("#pauseAiButton").addEventListener("click", () => {
    state.aiPaused = !state.aiPaused;
    saveState(state);
    renderMatch(state);
    scheduleAi(state);
  });
  $("#simulateAiButton")?.addEventListener("click", () => simulateAiInnings(state));
  $("#replayButton")?.addEventListener("click", () => {
    if (!state.lastEvent) return;
    playOutcomeAnimation(state.lastEvent);
  });

  renderMatch(state);
  scheduleAi(state);
}

function initResult() {
  const state = loadState();
  if (!state) {
    go("index.html");
    return;
  }

  if (state.phase !== "result" || !state.result) {
    go("match.html");
    return;
  }

  $("#resultTitle").textContent = state.result.title;
  $("#resultDetail").textContent = state.result.detail;
  renderScoreCards(state, "result");
  renderEventList($("#resultEventList"), state, Number.POSITIVE_INFINITY);

  $("#newMatchButton").addEventListener("click", () => {
    clearState();
    go("index.html");
  });

  $("#rematchButton").addEventListener("click", () => {
    const rematch = createMatch({
      mode: state.mode,
      overs: state.overs,
      wickets: state.wickets,
      players: state.players,
    });
    saveState(rematch);
    go("toss.html");
  });
}

const page = getPage();
if (page === "setup") initSetup();
if (page === "toss") initToss();
if (page === "match") initMatch();
if (page === "result") initResult();
