
const API_BASE_URL = "https://pelikunek-api.vergeljoseph-g-m.workers.dev";

const SOLVED_STORAGE_KEY = "phConnectionsSolved";

let puzzles = [];
let upcomingPuzzle = null;
let currentPuzzle = null;
let tiles = [];
let selectedTiles = [];
let solvedCategories = [];
let revealedHints = [];
let mistakes = 0;
let gameFinished = false;
let viewOnly = false;
let serverDate = null;
let lastPhilippineDate = null;
let refreshing = false;

// -----------------------------
// ELEMENTS
// -----------------------------

const $ = id => document.getElementById(id);

const board = $("board");
const message = $("message");
const solvedGroups = $("solvedGroups");
const submitBtn = $("submitBtn");
const gameOver = $("gameOver");
const gameOverTitle = $("gameOverTitle");
const gameOverText = $("gameOverText");

// -----------------------------
// API HELPERS
// -----------------------------

async function apiFetch(endpoint) {
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    method: "GET",
    cache: "no-store",
    headers: {
      Accept: "application/json"
    }
  });

  const data = await response.json();

  if (!response.ok || data.success === false) {
    throw new Error(data.error || `API error: ${response.status}`);
  }

  return data;
}

function parsePuzzleRecord(record) {
  if (!record) return null;

  // D1 records store the puzzle inside puzzle_json.
  if (typeof record.puzzle_json === "string") {
    try {
      const parsed = JSON.parse(record.puzzle_json);
      return {
        ...parsed,
        date: parsed.date || record.date,
        puzzle_number: parsed.puzzle_number ?? record.puzzle_number
      };
    } catch {
      return null;
    }
  }

  if (record.puzzle_json && typeof record.puzzle_json === "object") {
    return {
      ...record.puzzle_json,
      date: record.puzzle_json.date || record.date,
      puzzle_number:
        record.puzzle_json.puzzle_number ?? record.puzzle_number
    };
  }

  if (record.categories) return record;

  if (record.puzzle && record.puzzle.categories) {
    return record.puzzle;
  }

  return null;
}

function getPuzzleList(data) {
  const list = data.puzzles || data.results || data.data || [];

  return Array.isArray(list) ? list : [];
}

// -----------------------------
// STORAGE
// -----------------------------

function getSolvedPuzzles() {
  try {
    const stored = JSON.parse(
      localStorage.getItem(SOLVED_STORAGE_KEY)
    );

    return Array.isArray(stored) ? stored : [];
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

    localStorage.setItem(
      SOLVED_STORAGE_KEY,
      JSON.stringify(solved)
    );
  }
}

// -----------------------------
// DATE HELPERS
// -----------------------------

function formatDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);

  const date = new Date(Date.UTC(year, month - 1, day));

  return date.toLocaleDateString("en-PH", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric"
  });
}

// -----------------------------
// LOAD FROM CLOUDFLARE
// -----------------------------

async function loadDatabase() {
  if (refreshing) return;

  refreshing = true;

  try {
    message.textContent = "Loading puzzles...";

    // Get the official date from the server.
    const timeData = await apiFetch("/api/time");

    if (!timeData.date) {
      throw new Error("Server date is unavailable.");
    }

    serverDate = timeData.date;

    // Get released puzzles and upcoming puzzle metadata.
    const listData = await apiFetch("/api/puzzles");

    const records = getPuzzleList(listData);

    puzzles = records
      .map(parsePuzzleRecord)
      .filter(validatePuzzle)
      .sort((a, b) => b.date.localeCompare(a.date));

    // Find upcoming puzzle metadata.
    upcomingPuzzle = records
      .filter(record => record.date && record.date > serverDate)
      .sort((a, b) => a.date.localeCompare(b.date))[0] || null;

    // The server decides which puzzle is available today.
    const todayData = await apiFetch("/api/puzzle/today");

    const todayPuzzle = parsePuzzleRecord(
      todayData.puzzle || todayData.data || todayData
    );

    if (!validatePuzzle(todayPuzzle)) {
      throw new Error("Today's puzzle is unavailable or invalid.");
    }

    // Ensure the returned puzzle is not a future puzzle.
    if (todayPuzzle.date > serverDate) {
      throw new Error("The server returned a future puzzle.");
    }

    // Keep the active puzzle available in the archive.
    if (!puzzles.some(p => p.date === todayPuzzle.date)) {
      puzzles.push(todayPuzzle);
    }

    puzzles.sort((a, b) => b.date.localeCompare(a.date));

    renderUpcoming();

    lastPhilippineDate = serverDate;

    startPuzzle(
      todayPuzzle,
      isPuzzleSolved(todayPuzzle)
    );

  } catch (error) {
    console.error("Puzzle loading error:", error);

    message.textContent =
      "Unable to load puzzles. Please refresh the page.";

    message.className = "message error";

  } finally {
    refreshing = false;
  }
}

// -----------------------------
// FETCH ARCHIVE PUZZLE
// -----------------------------

async function fetchPuzzleByDate(date) {
  const data = await apiFetch(
    `/api/puzzle?date=${encodeURIComponent(date)}`
  );

  const puzzle = parsePuzzleRecord(
    data.puzzle || data.data || data
  );

  if (!validatePuzzle(puzzle)) {
    throw new Error("Invalid archive puzzle.");
  }

  // Never allow a future puzzle to be loaded.
  if (puzzle.date > serverDate) {
    throw new Error("This puzzle has not been released.");
  }

  return puzzle;
}

// -----------------------------
// VALIDATE PUZZLE
// -----------------------------

function validatePuzzle(puzzle) {
  if (!puzzle || typeof puzzle !== "object") return false;

  if (!puzzle.date || !Array.isArray(puzzle.categories)) {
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
// UPCOMING PUZZLE
// -----------------------------

function renderUpcoming() {
  const element = $("upcomingPuzzle");

  if (!element) return;

  element.innerHTML = "";

  if (!upcomingPuzzle || !upcomingPuzzle.date) {
    element.classList.add("hidden");
    return;
  }

  element.classList.remove("hidden");

  const label = document.createElement("span");
  label.className = "upcoming-label";
  label.textContent = "UP NEXT";

  const title = document.createElement("strong");
  title.className = "upcoming-title";

  title.textContent =
    `PUZZLE #${String(
      upcomingPuzzle.puzzle_number ?? "—"
    ).padStart(3, "0")}`;

  const date = document.createElement("span");
  date.className = "upcoming-date";
  date.textContent = formatDate(upcomingPuzzle.date);

  const unlock = document.createElement("span");
  unlock.className = "upcoming-unlock";

  unlock.textContent =
    `Unlocks at ${formatDate(upcomingPuzzle.date)} · 12:00 AM (PHT)`;

  element.append(label, title, date, unlock);
}

// -----------------------------
// START PUZZLE
// -----------------------------

function startPuzzle(puzzle, showSolved = false) {
  if (!validatePuzzle(puzzle)) return;

  $("shareResultsBtn").classList.add("hidden");

  currentPuzzle = puzzle;

  selectedTiles = [];
  solvedCategories = [];
  revealedHints = [];
  mistakes = 0;

  gameFinished = false;
  viewOnly = showSolved;

  tiles = [];

  $("puzzleNumber").textContent =
    puzzle.puzzle_number ?? "—";

  $("puzzleDate").textContent =
    formatDate(puzzle.date);

  $("gameOver").classList.add("hidden");

  $("revealBtn").classList.remove("hidden");
  $("restartBtn").classList.remove("hidden");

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
    $("restartBtn").classList.add("hidden");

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

  renderBoard();
  renderSolvedGroups();
  renderMistakes();
  renderHints();
  updateSubmitButton();

  $("gameOver").classList.add("hidden");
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
    selectedTiles = selectedTiles.filter(id => id !== tileId);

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
  ) return;

  const selected = tiles.filter(tile =>
    selectedTiles.includes(tile.id)
  );

  const selectedCategoryIndexes = selected.map(
    tile => tile.categoryIndex
  );

  const firstCategory = selectedCategoryIndexes[0];

  const isCorrect = selectedCategoryIndexes.every(
    index => index === firstCategory
  );

  if (isCorrect) {
    const category = currentPuzzle.categories[firstCategory];

    if (!solvedCategories.includes(category)) {
      solvedCategories.push(category);
    }

    selectedTiles = [];

    message.textContent = "Correct! You found a connection.";
    message.className = "message success";

    renderSolvedGroups();
    renderBoard();
    renderMistakes();
    renderHints();
    updateSubmitButton();

    if (solvedCategories.length === 4) {
      finishGame(true);
    }

    return;
  }

  // ONE AWAY: exactly three answers belong to one category.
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

  if (isOneAway) {
    message.textContent = "One away! You're very close.";
    message.className = "message error";
  } else {
    message.textContent = "Not quite. Try another combination.";
    message.className = "message error";
  }

  if (mistakes >= 4) {
    finishGame(false);
  }
}

// -----------------------------
// SOLVED GROUPS
// -----------------------------

function createSolvedGroup(category) {
  const group = document.createElement("div");

  group.className =
    `solved-group ${category.color || "yellow"}`;

  const name = document.createElement("div");
  name.className = "category-name";
  name.textContent = category.category;

  const answers = document.createElement("div");
  answers.className = "category-answers";
  answers.textContent = category.answers.join(" · ");

  group.append(name, answers);

  return group;
}

function renderSolvedGroups() {
  solvedGroups.innerHTML = "";

  solvedCategories.forEach(category => {
    solvedGroups.appendChild(createSolvedGroup(category));
  });
}

function renderAllSolvedGroups() {
  solvedGroups.innerHTML = "";

  currentPuzzle.categories.forEach(category => {
    solvedGroups.appendChild(createSolvedGroup(category));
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
    const alreadySolved = solvedCategories.includes(category);
    const alreadyRevealed = revealedHints.includes(index);

    if (alreadySolved) return;

    if (alreadyRevealed) {
      const card = document.createElement("div");
      card.className = "hint-card";

      const title = document.createElement("strong");
      title.textContent = "HINT REVEALED";

      const description = document.createElement("span");
      description.textContent = category.category;

      card.append(title, description);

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

  $("hintsRemaining").textContent = `${remaining} LEFT`;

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

  renderHints();

  message.textContent = "A category hint has been revealed.";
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

    gameOverTitle.textContent = "Perfectly connected!";

    gameOverText.textContent =
      "You successfully solved all four categories.";

    $("revealBtn").classList.add("hidden");
    $("restartBtn").classList.add("hidden");

  } else {
    message.textContent =
      "Game over! You've used all four mistakes.";

    message.className = "message error";

    gameOverTitle.textContent = "Out of mistakes!";

    gameOverText.textContent =
      "You can reveal the answers and review the four categories.";

    $("revealBtn").classList.remove("hidden");
    $("restartBtn").classList.remove("hidden");
  }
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

  message.textContent = "All four categories have been revealed.";
  message.className = "message success";
}

// -----------------------------
// RESTART CURRENT PUZZLE
// -----------------------------

function restartPuzzle() {
  if (!currentPuzzle) return;

  startPuzzle(currentPuzzle, false);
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

async function renderArchive() {
  const archiveList = $("archiveList");

  archiveList.innerHTML = "";

  // Only puzzles supplied as released by the API are shown.
  const availablePuzzles = puzzles
    .filter(puzzle => puzzle.date <= serverDate)
    .sort((a, b) => b.date.localeCompare(a.date));

  const solved = getSolvedPuzzles();

  $("archiveCount").textContent = availablePuzzles.length;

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

    if (currentPuzzle && currentPuzzle.date === puzzle.date) {
      item.classList.add("current");
    }

    const info = document.createElement("div");
    info.className = "archive-item-info";

    const title = document.createElement("strong");

    title.textContent =
      `Puzzle #${puzzle.puzzle_number ?? index + 1}`;

    const date = document.createElement("span");
    date.textContent = formatDate(puzzle.date);

    info.append(title, date);

    const action = document.createElement("button");
    action.className = "archive-action";

    if (isSolved) {
      action.textContent = "SOLVED · VIEW";
      action.classList.add("solved");
    } else {
      action.textContent = "PLAY";
    }

    action.addEventListener("click", async () => {
      action.disabled = true;

      try {
        closeArchive();

        // Load from the server, not from a public JSON file.
        const archivePuzzle = await fetchPuzzleByDate(puzzle.date);

        startPuzzle(
          archivePuzzle,
          isPuzzleSolved(archivePuzzle)
        );

        window.scrollTo({
          top: 0,
          behavior: "smooth"
        });

      } catch (error) {
        console.error(error);

        openArchive();

        alert("Unable to load this puzzle. Please try again.");

      } finally {
        action.disabled = false;
      }
    });

    item.append(info, action);

    archiveList.appendChild(item);
  });
}

// -----------------------------
// SHARE RESULTS
// -----------------------------

function generateShareText() {
  if (!currentPuzzle) return "";

  const date = formatDate(currentPuzzle.date);

  const resultGrid = [
    "🟣🟣🟣🟣",
    "🟢🟢🟢🟢",
    "🔵🔵🔵🔵",
    "🟡🟡🟡🟡"
  ];

  const mistakeGrid =
    "🔴".repeat(mistakes) +
    "⚪".repeat(Math.max(0, 4 - mistakes));

  const hintsUsed = revealedHints.length;

  return [
    `PelikuLARO | PeliKUNEK - ${date}`,
    "",
    ...resultGrid,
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
      feedback.textContent = "Unable to copy. Please try again.";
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

$("shareResultsBtn").addEventListener("click", openShareModal);

$("closeShareBtn").addEventListener("click", closeShareModal);

$("shareBackdrop").addEventListener("click", closeShareModal);

$("copyShareBtn").addEventListener("click", copyShareResults);

$("shuffleBtn").addEventListener("click", shuffleBoard);

$("deselectBtn").addEventListener("click", deselectAll);

$("submitBtn").addEventListener("click", checkAnswer);

$("revealBtn").addEventListener("click", revealAnswers);

$("restartBtn").addEventListener("click", restartPuzzle);

$("previousPuzzlesBtn").addEventListener("click", openArchive);

$("closeArchiveBtn").addEventListener("click", closeArchive);

$("archiveBackdrop").addEventListener("click", closeArchive);

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeArchive();
    closeShareModal();
  }
});

// -----------------------------
// SERVER DATE VALIDATION
// -----------------------------

async function checkServerDate() {
  try {
    const data = await apiFetch("/api/time");

    if (!data.date) return;

    if (data.date !== lastPhilippineDate) {
      console.log("Philippine date changed. Refreshing puzzles.");

      await loadDatabase();
    }

  } catch (error) {
    console.error("Server time check failed:", error);
  }
}

// -----------------------------
// INITIALIZE GAME
// -----------------------------

loadDatabase();

// Check the SERVER date every 30 seconds.
// Device date and timezone are never used for unlocking.
setInterval(checkServerDate, 30000);
