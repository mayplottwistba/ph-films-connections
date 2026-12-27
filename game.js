const API_BASE_URL = "https://pelikunek-api.mayplottwistba.workers.dev";

const SOLVED_STORAGE_KEY = "phConnectionsSolved";

let puzzles = [];
let currentPuzzle = null;
let tiles = [];
let selectedTiles = [];
let solvedCategories = [];
let revealedHints = [];
let mistakes = 0;
// Every submitted guess, including incorrect and correct combinations.
let guessHistory = [];
let gameFinished = false;
let viewOnly = false;

// -----------------------------
// ELEMENTS
// -----------------------------

const $ = (id) => document.getElementById(id);

const board = $("board");
const message = $("message");
const solvedGroups = $("solvedGroups");
const submitBtn = $("submitBtn");
const gameOver = $("gameOver");
const gameOverTitle = $("gameOverTitle");
const gameOverText = $("gameOverText");

// -----------------------------
// STORAGE
// -----------------------------

function getSolvedPuzzles() {
  try {
    return JSON.parse(localStorage.getItem(SOLVED_STORAGE_KEY)) || [];
  } catch {
    return [];
  }
}

function isPuzzleSolved(puzzle) {
  return getSolvedPuzzles().includes(puzzle.date);
}

function saveSolvedPuzzle(puzzle) {
  const solved = getSolvedPuzzles();

  if (!solved.includes(puzzle.date)) {
    solved.push(puzzle.date);
    localStorage.setItem(SOLVED_STORAGE_KEY, JSON.stringify(solved));
  }
}

// Save each puzzle's progress separately so refreshing cannot restore lives.
const PROGRESS_STORAGE_KEY = "phConnectionsProgress";

function getPuzzleProgress(date) {
  try {
    const allProgress = JSON.parse(localStorage.getItem(PROGRESS_STORAGE_KEY)) || {};
    return allProgress[date] || null;
  } catch {
    return null;
  }
}

function savePuzzleProgress(extra = {}) {
  if (!currentPuzzle) return;

  try {
    const allProgress = JSON.parse(localStorage.getItem(PROGRESS_STORAGE_KEY)) || {};
    allProgress[currentPuzzle.date] = {
      mistakes,
      guessHistory,
      revealedHints,
      solvedCategoryIndexes: solvedCategories.map(category =>
        currentPuzzle.categories.indexOf(category)
      ),
      tileOrder: tiles.map(tile => tile.id),
      status: gameFinished ? (viewOnly ? "revealed" : "finished") : "playing",
      ...extra
    };
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(allProgress));
  } catch (error) {
    console.warn("Unable to save puzzle progress:", error);
  }
}

// -----------------------------
// SERVER DATE / UPCOMING PUZZLE
// -----------------------------

let serverDate = null;
let nextUpcomingPuzzle = null;

function renderUpcoming() {
  const upcomingElement = $("upcomingPuzzle");

  if (!upcomingElement) return;

  const upcoming = nextUpcomingPuzzle;

  upcomingElement.innerHTML = "";

  if (!upcoming) {
    upcomingElement.classList.add("hidden");
    return;
  }

  upcomingElement.classList.remove("hidden");

  const label = document.createElement("span");
  label.className = "upcoming-label";
  label.textContent = "UP NEXT";

  const title = document.createElement("strong");
  title.className = "upcoming-title";
  title.textContent =
    `PUZZLE #${String(upcoming.puzzle_number ?? "—").padStart(3, "0")}`;

  const date = document.createElement("span");
  date.className = "upcoming-date";
  date.textContent = formatDate(upcoming.date);

  const unlock = document.createElement("span");
  unlock.className = "upcoming-unlock";
  unlock.textContent =
    `Unlocks at ${formatDate(upcoming.date)} · 12:00 AM (PHT)`;

  upcomingElement.append(label, title, date, unlock);
}

function formatDate(dateString) {
  const date = new Date(`${dateString}T00:00:00Z`);

  return date.toLocaleDateString("en-PH", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric"
  });
}

// -----------------------------
// LOAD RELEASED PUZZLE AND ARCHIVE FROM SERVER
// -----------------------------

let isFirstDatabaseLoad = true;
let databaseRequestInProgress = false;

// Keep an archive-selected puzzle active during background refreshes.
let archivePuzzleSelected = false;
let latestReleasedPuzzleDate = null;

// Get authoritative date from Cloudflare.
async function fetchServerDate() {
  const response = await fetch(`${API_BASE_URL}/api/time`, {
    method: "GET",
    cache: "no-store",
    headers: {
      "Accept": "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(
      `Server time API returned HTTP ${response.status}.`
    );
  }

  const data = await response.json();

  if (
    !data.success ||
    !/^\d{4}-\d{2}-\d{2}$/.test(data.date || "")
  ) {
    throw new Error(
      "Invalid date returned by the server time API."
    );
  }

  return data.date;
}

// Get the latest released puzzle from Cloudflare.
async function fetchTodayPuzzle() {
  const response = await fetch(`${API_BASE_URL}/api/puzzle/today`, {
    method: "GET",
    cache: "no-store",
    headers: {
      "Accept": "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(
      `Today's puzzle API returned HTTP ${response.status}.`
    );
  }

  const data = await response.json();

  if (!data.success) {
    throw new Error(
      data.error || "Unable to retrieve today's puzzle."
    );
  }

  return {
    puzzle: data.puzzle || null,
    upcoming: data.upcoming || null
  };
}

// Get released puzzles only for the archive.
async function fetchArchivePuzzleData() {
  const response = await fetch(`${API_BASE_URL}/api/puzzle/archive`, {
    method: "GET",
    cache: "no-store",
    headers: {
      "Accept": "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(
      `Puzzle archive API returned HTTP ${response.status}.`
    );
  }

  const data = await response.json();

  if (!data.success || !Array.isArray(data.puzzles)) {
    throw new Error(
      "Invalid response from puzzle archive API."
    );
  }

  return data.puzzles;
}

// Main database loader.
async function loadDatabase({ silent = false } = {}) {
  if (databaseRequestInProgress) return;

  databaseRequestInProgress = true;

  try {
    if (!silent) {
      message.textContent = "Loading puzzles...";
      message.className = "message";
    }

    // Get the authoritative Manila date first.
    const authoritativeDate = await fetchServerDate();

    // Fetch only the latest released puzzle and released archive.
    const [todayData, archivePuzzles] = await Promise.all([
      fetchTodayPuzzle(),
      fetchArchivePuzzleData()
    ]);

    serverDate = authoritativeDate;

    // Validate archive records and exclude anything dated in the future.
    puzzles = archivePuzzles
      .filter(validatePuzzle)
      .filter(puzzle => puzzle.date <= serverDate)
      .sort((a, b) => b.date.localeCompare(a.date));

    // Upcoming metadata contains only a puzzle number and release date.
    nextUpcomingPuzzle =
      todayData.upcoming &&
      typeof todayData.upcoming.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(todayData.upcoming.date) &&
      todayData.upcoming.date > serverDate
        ? todayData.upcoming
        : null;

    renderUpcoming();

    const latestPuzzle = todayData.puzzle;
    latestReleasedPuzzleDate = latestPuzzle?.date || null;

    // No released puzzles yet.
    if (
      !latestPuzzle ||
      !validatePuzzle(latestPuzzle) ||
      latestPuzzle.date > serverDate
    ) {
      if (isFirstDatabaseLoad) {
        board.innerHTML = "";
        solvedGroups.innerHTML = "";

        message.textContent =
          "The first puzzle has not been released yet. Please check back soon.";

        message.className = "message";
      }

      isFirstDatabaseLoad = false;
      return;
    }

    // Keep the archive and today's puzzle data consistent.
    if (!puzzles.some(puzzle => puzzle.date === latestPuzzle.date)) {
      puzzles.unshift(latestPuzzle);
      puzzles.sort((a, b) => b.date.localeCompare(a.date));
    }

    const shouldStartPuzzle =
      isFirstDatabaseLoad ||
      !currentPuzzle ||
      (
        !archivePuzzleSelected &&
        currentPuzzle.date !== latestPuzzle.date
      );

    if (shouldStartPuzzle) {
      archivePuzzleSelected = false;

      startPuzzle(
        latestPuzzle,
        isPuzzleSolved(latestPuzzle)
      );
    }

    isFirstDatabaseLoad = false;

  } catch (error) {
    console.error("Unable to load puzzles:", error);

    if (!silent || isFirstDatabaseLoad) {
      message.textContent =
        "Unable to connect to the puzzle server. Please try again shortly.";

      message.className = "message error";
    }

  } finally {
    databaseRequestInProgress = false;
  }
}

// -----------------------------
// VALIDATE PUZZLE
// -----------------------------

function validatePuzzle(puzzle) {
  if (!puzzle || typeof puzzle !== "object") {
    return false;
  }

  if (
    typeof puzzle.date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(puzzle.date) ||
    !Array.isArray(puzzle.categories)
  ) {
    return false;
  }

  if (puzzle.categories.length !== 4) {
    return false;
  }

  const allAnswers = [];

  for (const category of puzzle.categories) {
    if (
      !category.category ||
      !Array.isArray(category.answers) ||
      category.answers.length !== 4
    ) {
      return false;
    }

    allAnswers.push(...category.answers);
  }

  return new Set(
    allAnswers.map(answer =>
      String(answer).trim().toLowerCase()
    )
  ).size === 16;
}

// -----------------------------
// START PUZZLE
// -----------------------------

function startPuzzle(puzzle, showSolved = false) {
  $("shareResultsBtn").classList.add("hidden");

  currentPuzzle = puzzle;

  selectedTiles = [];
  solvedCategories = [];
  revealedHints = [];
  mistakes = 0;
  guessHistory = [];
  gameFinished = false;
  viewOnly = showSolved;

  tiles = [];

  $("puzzleNumber").textContent =
    puzzle.puzzle_number ?? "—";

  $("puzzleDate").textContent =
    formatDate(puzzle.date);

  $("gameOver").classList.add("hidden");

  $("revealBtn").classList.remove("hidden");

  $("message").className = "message";

  // PREVIOUSLY SOLVED PUZZLE
  if (viewOnly) {
    message.textContent =
      "You have already solved this puzzle. Here are the answers.";

    gameFinished = true;

    $("shareResultsBtn").classList.remove("hidden");

    solvedCategories = [...puzzle.categories];

    renderAllSolvedGroups();
    renderBoard();
    renderMistakes();
    renderHints();

    $("gameOver").classList.remove("hidden");

    $("gameOverTitle").textContent = "Puzzle solved!";

    $("gameOverText").textContent =
      "You can review all four connections below.";

    $("revealBtn").classList.add("hidden");

    return;
  }

  // NEW / UNSOLVED PUZZLE
  message.textContent =
    "Find four groups of four related films.";

  message.className = "message";

  puzzle.categories.forEach((category, categoryIndex) => {
    category.answers.forEach((answer, answerIndex) => {
      tiles.push({
        id: `${categoryIndex}-${answerIndex}`,
        title: answer,
        categoryIndex
      });
    });
  });

  shuffleArray(tiles);

  // Restore this puzzle's saved state, including mistakes and a game-over.
  const savedProgress = getPuzzleProgress(puzzle.date);
  if (savedProgress) {
    mistakes = Math.min(4, Math.max(0, Number(savedProgress.mistakes) || 0));
    guessHistory = Array.isArray(savedProgress.guessHistory)
      ? savedProgress.guessHistory
      : [];
    revealedHints = Array.isArray(savedProgress.revealedHints)
      ? savedProgress.revealedHints
      : [];

    const solvedIndexes = Array.isArray(savedProgress.solvedCategoryIndexes)
      ? savedProgress.solvedCategoryIndexes
      : [];
    solvedCategories = solvedIndexes
      .filter(index => Number.isInteger(index) && puzzle.categories[index])
      .map(index => puzzle.categories[index]);

    if (Array.isArray(savedProgress.tileOrder)) {
      const orderedTiles = savedProgress.tileOrder
        .map(id => tiles.find(tile => tile.id === id))
        .filter(Boolean);
      if (orderedTiles.length === tiles.length) tiles = orderedTiles;
    }

    if (savedProgress.status === "revealed") {
      viewOnly = true;
      gameFinished = true;
      solvedCategories = [...puzzle.categories];
    } else if (savedProgress.status === "finished" || mistakes >= 4) {
      gameFinished = true;
    }
  }

  if (viewOnly) {
    renderAllSolvedGroups();
    renderBoard();
    renderMistakes();
    renderHints();
    updateSubmitButton();
    $("shareResultsBtn").classList.remove("hidden");
    $("gameOver").classList.add("hidden");
    message.textContent = "All four categories have been revealed.";
    message.className = "message success";
    return;
  }

  renderBoard();
  renderSolvedGroups();
  renderMistakes();
  renderHints();
  updateSubmitButton();

  if (gameFinished) {
    message.textContent = "Game over! You've used all four mistakes.";
    message.className = "message error";
    gameOverTitle.textContent = "Out of mistakes!";
    gameOverText.textContent =
      "You can reveal the answers and review the four categories.";
    $("gameOver").classList.remove("hidden");
    $("revealBtn").classList.remove("hidden");
    $("shareResultsBtn").classList.remove("hidden");
  } else {
    $("gameOver").classList.add("hidden");
    message.textContent = savedProgress
      ? "Your previous progress has been restored. Keep going!"
      : "Find four groups of four related films.";
    message.className = "message";
  }
}
// -----------------------------
// SHUFFLE
// -----------------------------

function shuffleArray(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));

    [array[i], array[j]] = [array[j], array[i]];
  }

  return array;
}

function shuffleBoard() {
  if (gameFinished || viewOnly) return;

  shuffleArray(tiles);
  renderBoard();
}

// -----------------------------
// RENDER BOARD
// -----------------------------

function renderBoard() {
  board.innerHTML = "";

  const remainingTiles = tiles.filter(tile => {
    return !solvedCategories.some(category =>
      category.answers.some(answer =>
        answer.toLowerCase() === tile.title.toLowerCase()
      )
    );
  });

  remainingTiles.forEach(tile => {
    const button = document.createElement("button");

    button.className = "tile";
    button.textContent = tile.title;
    button.type = "button";
    button.dataset.id = tile.id;

    if (selectedTiles.includes(tile.id)) {
      button.classList.add("selected");
      button.setAttribute("aria-pressed", "true");
    } else {
      button.setAttribute("aria-pressed", "false");
    }

    if (viewOnly || gameFinished) {
      button.disabled = true;
    } else {
      button.addEventListener("click", () => {
        selectTile(tile.id);
      });
    }

    board.appendChild(button);
  });

  if (viewOnly) {
    board.innerHTML = "";
  }
}

// -----------------------------
// SELECT / DESELECT
// -----------------------------

function selectTile(tileId) {
  if (gameFinished || viewOnly) return;

  if (selectedTiles.includes(tileId)) {
    selectedTiles = selectedTiles.filter(
      id => id !== tileId
    );

  } else {
    if (selectedTiles.length >= 4) return;

    selectedTiles.push(tileId);
  }

  renderBoard();
  updateSubmitButton();
}

function deselectAll() {
  if (gameFinished || viewOnly) return;

  selectedTiles = [];

  renderBoard();
  updateSubmitButton();
}

function updateSubmitButton() {
  submitBtn.disabled =
    selectedTiles.length !== 4 ||
    gameFinished ||
    viewOnly;
}

// -----------------------------
// CHECK ANSWER
// -----------------------------

function checkAnswer() {
  if (
    gameFinished ||
    viewOnly ||
    selectedTiles.length !== 4
  ) {
    return;
  }

  // selectedTiles stores click order; do not reorder via the tiles array.
  const selected = selectedTiles
    .map(id => tiles.find(tile => tile.id === id))
    .filter(Boolean);

  if (selected.length !== 4) return;

  const selectedCategoryIndexes = selected.map(
    tile => tile.categoryIndex
  );

  const firstCategory = selectedCategoryIndexes[0];

  // Record the exact color/category order of every submitted guess.
  // This includes correct guesses, not only mistakes.
  const colorEmoji = {
    violet: "🟣",
    purple: "🟣",
    green: "🟢",
    blue: "🔵",
    yellow: "🟡"
  };
  guessHistory.push(selectedCategoryIndexes.map(index => {
    const color = String(currentPuzzle.categories[index]?.color || "yellow").toLowerCase();
    return colorEmoji[color] || "🟡";
  }).join(""));

  const isCorrect = selectedCategoryIndexes.every(
    index => index === firstCategory
  );

  if (isCorrect) {
    const category =
      currentPuzzle.categories[firstCategory];

    if (!solvedCategories.includes(category)) {
      solvedCategories.push(category);
    }

    selectedTiles = [];

    message.textContent =
      "Correct! You found a connection.";

    message.className = "message success";

    renderSolvedGroups();
    renderBoard();
    renderHints();
    updateSubmitButton();
    savePuzzleProgress();

    if (solvedCategories.length === 4) {
      finishGame(true);
    }

    return;
  }

  // Check whether the guess has exactly three correct films.
  const isOneAway = selectedCategoryIndexes.some(index => {
    return selectedCategoryIndexes.filter(
      value => value === index
    ).length === 3;
  });

  mistakes++;
  selectedTiles = [];

  renderBoard();
  renderMistakes();
  updateSubmitButton();
  savePuzzleProgress();

  if (isOneAway) {
    message.textContent =
      "One away! You're very close.";

    message.className = "message error";

  } else {
    message.textContent =
      "Not quite. Try another combination.";

    message.className = "message error";
  }

  if (mistakes >= 4) {
    finishGame(false);
  }
}

// -----------------------------
// SOLVED GROUPS
// -----------------------------

function renderSolvedGroups() {
  solvedGroups.innerHTML = "";

  solvedCategories.forEach(category => {
    const group = document.createElement("div");

    group.className =
      `solved-group ${category.color || "yellow"}`;

    const name = document.createElement("div");
    name.className = "category-name";
    name.textContent = category.category;

    const answers = document.createElement("div");
    answers.className = "category-answers";
    answers.textContent = category.answers.join(" · ");

    group.appendChild(name);
    group.appendChild(answers);

    solvedGroups.appendChild(group);
  });
}

function renderAllSolvedGroups() {
  solvedGroups.innerHTML = "";

  currentPuzzle.categories.forEach(category => {
    const group = document.createElement("div");

    group.className =
      `solved-group ${category.color || "yellow"}`;

    const name = document.createElement("div");
    name.className = "category-name";
    name.textContent = category.category;

    const answers = document.createElement("div");
    answers.className = "category-answers";
    answers.textContent = category.answers.join(" · ");

    group.appendChild(name);
    group.appendChild(answers);

    solvedGroups.appendChild(group);
  });
}

// -----------------------------
// MISTAKES
// -----------------------------

function renderMistakes() {
  const dots = $("mistakeDots").querySelectorAll("span");

  dots.forEach((dot, index) => {
    dot.classList.toggle("used", index < mistakes);
  });
}

// -----------------------------
// HINTS
// -----------------------------

function renderHints() {
  const revealedContainer = $("revealedHints");
  const availableContainer = $("availableHints");

  revealedContainer.innerHTML = "";
  availableContainer.innerHTML = "";

  if (viewOnly) {
    $("hintsRemaining").textContent = "0 LEFT";
    return;
  }

  currentPuzzle.categories.forEach((category, index) => {
    const alreadySolved =
      solvedCategories.includes(category);

    const alreadyRevealed =
      revealedHints.includes(index);

    if (alreadySolved) {
      return;
    }

    if (alreadyRevealed) {
      const card = document.createElement("div");
      card.className = "hint-card";

      const title = document.createElement("strong");
      title.textContent = "HINT REVEALED";

      const description = document.createElement("span");
      description.textContent = category.category;

      card.appendChild(title);
      card.appendChild(description);

      revealedContainer.appendChild(card);
      return;
    }

    const button = document.createElement("button");
    button.className = "hint-button";
    button.type = "button";

    const label = document.createElement("span");
    label.textContent = "＋";

    button.textContent = "Reveal a category hint";
    button.appendChild(label);

    button.addEventListener("click", () => {
      revealHint(index);
    });

    availableContainer.appendChild(button);
  });

  const remaining = 4 - revealedHints.length;

  $("hintsRemaining").textContent =
    `${remaining} LEFT`;

  if (availableContainer.children.length === 0) {
    const empty = document.createElement("p");

    empty.className = "archive-empty";
    empty.textContent = "No more hints available.";

    availableContainer.appendChild(empty);
  }
}

function revealHint(index) {
  if (gameFinished || viewOnly) return;

  if (revealedHints.includes(index)) return;

  const category = currentPuzzle.categories[index];

  if (solvedCategories.includes(category)) return;

  revealedHints.push(index);
  savePuzzleProgress();

  renderHints();

  message.textContent =
    "A category hint has been revealed.";

  message.className = "message success";
}

// -----------------------------
// FINISH GAME
// -----------------------------

function finishGame(won) {
  gameFinished = true;
  selectedTiles = [];

  renderBoard();
  updateSubmitButton();

  $("gameOver").classList.remove("hidden");
  $("shareResultsBtn").classList.remove("hidden");

  if (won) {
    saveSolvedPuzzle(currentPuzzle);

    message.textContent =
      "Congratulations! You found all four connections.";

    message.className = "message success";

    gameOverTitle.textContent =
      "Perfectly connected!";

    gameOverText.textContent =
      "You successfully solved all four categories.";

    $("revealBtn").classList.add("hidden");

  } else {
    message.textContent =
      "Game over! You've used all four mistakes.";

    message.className = "message error";

    gameOverTitle.textContent =
      "Out of mistakes!";

    gameOverText.textContent =
      "You can reveal the answers and review the four categories.";

    $("revealBtn").classList.remove("hidden");
  }

  savePuzzleProgress();
}

// -----------------------------
// REVEAL ANSWERS
// -----------------------------

function revealAnswers() {
  if (!currentPuzzle) return;

  viewOnly = true;
  gameFinished = true;

  selectedTiles = [];
  solvedCategories = [...currentPuzzle.categories];

  renderAllSolvedGroups();
  renderBoard();
  renderHints();
  updateSubmitButton();

  $("gameOver").classList.add("hidden");

  message.textContent =
    "All four categories have been revealed.";

  message.className = "message success";
  savePuzzleProgress({ status: "revealed" });
}

// -----------------------------
// ARCHIVE
// -----------------------------

function openArchive() {
  renderArchive();

  $("archiveModal").classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeArchive() {
  $("archiveModal").classList.add("hidden");
  document.body.style.overflow = "";
}

function renderArchive() {
  const archiveList = $("archiveList");

  archiveList.innerHTML = "";

  // Only released puzzles are loaded into this array.
  const availablePuzzles = [...puzzles]
    .sort((a, b) => b.date.localeCompare(a.date));

  const solved = getSolvedPuzzles();

  $("archiveCount").textContent =
    availablePuzzles.length;

  $("archiveSolvedCount").textContent =
    availablePuzzles.filter(puzzle =>
      solved.includes(puzzle.date)
    ).length;

  if (availablePuzzles.length === 0) {
    archiveList.innerHTML =
      '<p class="archive-empty">No previous puzzles available.</p>';

    return;
  }

  availablePuzzles.forEach((puzzle, index) => {
    const isSolved = solved.includes(puzzle.date);

    const item = document.createElement("div");
    item.className = "archive-item";

    if (
      currentPuzzle &&
      currentPuzzle.date === puzzle.date
    ) {
      item.classList.add("current");
    }

    const info = document.createElement("div");
    info.className = "archive-item-info";

    const title = document.createElement("strong");

    title.textContent =
      `Puzzle #${puzzle.puzzle_number ?? index + 1}`;

    const date = document.createElement("span");
    date.textContent = formatDate(puzzle.date);

    info.appendChild(title);
    info.appendChild(date);

    const action = document.createElement("button");
    action.className = "archive-action";

    if (isSolved) {
      action.textContent = "SOLVED · VIEW";
      action.classList.add("solved");
    } else {
      action.textContent = "PLAY";
    }

    action.addEventListener("click", () => {
      closeArchive();

      // Lock older archive puzzles so background refreshes
      // cannot switch the player back to the latest puzzle.
      archivePuzzleSelected =
        puzzle.date !== latestReleasedPuzzleDate;

      startPuzzle(puzzle, isSolved);

      window.scrollTo({
        top: 0,
        behavior: "smooth"
      });
    });

    item.appendChild(info);
    item.appendChild(action);

    archiveList.appendChild(item);
  });
}

// -----------------------------
// SHARE RESULTS
// -----------------------------

function generateShareText() {
  if (!currentPuzzle) return "";

  const date = formatDate(currentPuzzle.date);

  // Show only the submitted guesses, in chronological order.
  // This replaces the old solved-category color grid entirely.
  const guessRows = guessHistory.length ? [...guessHistory] : [];

  const mistakeGrid =
    "🔴".repeat(mistakes) +
    "⚪".repeat(Math.max(0, 4 - mistakes));

  const hintsUsed = revealedHints.length;

  return [
    `PelikuLARO | PeliKUNEK - ${date}`,
    "",
    ...(guessRows.length ? guessRows : ["No guesses recorded."]),
    "",
    `Mistakes: ${mistakeGrid}`,
    `Hints used: ${hintsUsed}`,
    "",
    "https://mayplottwistba.github.io/ph-films-connections/"
  ].join("\n");
}

function openShareModal() {
  $("shareText").value = generateShareText();

  $("copyFeedback").textContent = "Ready to copy!";
  $("copyFeedback").className = "copy-feedback";

  $("shareModal").classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeShareModal() {
  $("shareModal").classList.add("hidden");
  document.body.style.overflow = "";
}

async function copyShareResults() {
  const text = $("shareText").value;
  const feedback = $("copyFeedback");

  try {
    await navigator.clipboard.writeText(text);

    feedback.textContent = "✓ Copied to clipboard!";
    feedback.className = "copy-feedback success";

    $("copyShareBtn").textContent = "✓";

  } catch (error) {
    const temporary = document.createElement("textarea");

    temporary.value = text;
    temporary.style.position = "fixed";
    temporary.style.opacity = "0";

    document.body.appendChild(temporary);

    temporary.select();

    const copied = document.execCommand("copy");

    temporary.remove();

    if (copied) {
      feedback.textContent = "✓ Copied to clipboard!";
      feedback.className = "copy-feedback success";

      $("copyShareBtn").textContent = "✓";

    } else {
      feedback.textContent =
        "Unable to copy. Please try again.";

      feedback.className = "copy-feedback";
    }
  }

  setTimeout(() => {
    $("copyShareBtn").textContent = "⧉";
  }, 1500);
}

// -----------------------------
// EVENT LISTENERS
// -----------------------------

$("shareResultsBtn").addEventListener(
  "click",
  openShareModal
);

$("closeShareBtn").addEventListener(
  "click",
  closeShareModal
);

$("shareBackdrop").addEventListener(
  "click",
  closeShareModal
);

$("copyShareBtn").addEventListener(
  "click",
  copyShareResults
);

$("shuffleBtn").addEventListener(
  "click",
  shuffleBoard
);

$("deselectBtn").addEventListener(
  "click",
  deselectAll
);

$("submitBtn").addEventListener(
  "click",
  checkAnswer
);

$("revealBtn").addEventListener(
  "click",
  revealAnswers
);

$("previousPuzzlesBtn").addEventListener(
  "click",
  openArchive
);

$("closeArchiveBtn").addEventListener(
  "click",
  closeArchive
);

$("archiveBackdrop").addEventListener(
  "click",
  closeArchive
);

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeArchive();
    closeShareModal();
  }
});

// -----------------------------
// START / SERVER-SYNCHRONIZED REFRESH
// -----------------------------

loadDatabase();

// Check for newly released puzzles every 30 seconds.
// The device clock is never used for release eligibility.

setInterval(() => {
  loadDatabase({ silent: true });
}, 30000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    loadDatabase({ silent: true });
  }
});
