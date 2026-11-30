const DATABASE_URL = "data/connections.json";

const SOLVED_STORAGE_KEY = "phConnectionsSolved";

let puzzles = [];
let currentPuzzle = null;
let tiles = [];
let selectedTiles = [];
let solvedCategories = [];
let revealedHints = [];
let mistakes = 0;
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

// -----------------------------
// DATE HELPERS
// -----------------------------

function getLocalDate() {
  // Always use Philippine time (GMT+8), regardless of the device timezone.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const values = {};
  parts.forEach(part => {
    values[part.type] = part.value;
  });

  return `${values.year}-${values.month}-${values.day}`;
}

function getNextUpcomingPuzzle() {
  const today = getLocalDate();

  return puzzles
    .filter(puzzle => puzzle.date > today)
    .sort((a, b) => a.date.localeCompare(b.date))[0] || null;
}

function renderUpcoming() {
  const upcomingElement = $("upcomingPuzzle");
  if (!upcomingElement) return;

  const upcoming = getNextUpcomingPuzzle();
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
  title.textContent = `PUZZLE #${String(upcoming.puzzle_number ?? "—").padStart(3, "0")}`;

  const date = document.createElement("span");
  date.className = "upcoming-date";
  date.textContent = formatDate(upcoming.date);

  const unlock = document.createElement("span");
  unlock.className = "upcoming-unlock";
  unlock.textContent = `Unlocks at ${formatDate(upcoming.date)} · 12:00 AM (PHT)`;

  upcomingElement.append(label, title, date, unlock);
}

function formatDate(dateString) {
  const date = new Date(`${dateString}T00:00:00`);

  return date.toLocaleDateString("en-PH", {
    month: "long",
    day: "numeric",
    year: "numeric"
  });
}

// -----------------------------
// LOAD DATABASE
// -----------------------------

async function loadDatabase() {
  try {
    message.textContent = "Loading puzzles...";

    const response = await fetch(DATABASE_URL, {
      cache: "no-store"
    });

    if (!response.ok) {
      throw new Error("Could not load connections.json.");
    }

    const data = await response.json();

    if (!Array.isArray(data.puzzles)) {
      throw new Error("Invalid puzzle database.");
    }

    puzzles = data.puzzles
      .filter(validatePuzzle)
      .sort((a, b) => b.date.localeCompare(a.date));

    if (!puzzles.length) {
      throw new Error("No valid puzzles found.");
    }

    // Show only the nearest future puzzle. Later future puzzles remain hidden.
    renderUpcoming();

    // Automatically load the newest puzzle dated today or earlier.
    const today = getLocalDate();

    const latestPuzzle = puzzles.find(
      puzzle => puzzle.date <= today
    );

    if (!latestPuzzle) {
      throw new Error("No puzzle is available yet.");
    }

    startPuzzle(latestPuzzle, isPuzzleSolved(latestPuzzle));

  } catch (error) {
    console.error(error);
    message.textContent =
      "Unable to load the puzzles. Please check your connections.json file.";
    message.className = "message error";
  }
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

  return new Set(allAnswers.map(
    answer => String(answer).trim().toLowerCase()
  )).size === 16;
}

// -----------------------------
// START PUZZLE
// -----------------------------

function startPuzzle(puzzle, showSolved = false) {
  // Hide Share Results by default.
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

    // Show Share Results even when viewing a solved puzzle.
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

  mistakes++;

  selectedTiles = [];

  renderBoard();
  renderMistakes();
  updateSubmitButton();

  if (mistakes >= 4) {
    finishGame(false);
  } else {
    message.textContent = "Not quite! Try another combination.";
    message.className = "message error";
  }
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
    renderHints();
    updateSubmitButton();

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
    const alreadySolved = solvedCategories.includes(category);
    const alreadyRevealed = revealedHints.includes(index);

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

    message.textContent = "Congratulations! You found all four connections.";
    message.className = "message success";

    gameOverTitle.textContent = "Perfectly connected!";
    gameOverText.textContent =
      "You successfully solved all four categories.";

    $("revealBtn").classList.add("hidden");
    $("restartBtn").classList.add("hidden");

  } else {
    message.textContent = "Game over! You've used all four mistakes.";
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

function renderArchive() {
  const archiveList = $("archiveList");

  archiveList.innerHTML = "";

  const today = getLocalDate();

  const availablePuzzles = puzzles
    .filter(puzzle => puzzle.date <= today)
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
      startPuzzle(puzzle, isSolved);
      window.scrollTo({ top: 0, behavior: "smooth" });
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

  // Four rows in the requested color order.
  const resultGrid = [
    "🟣🟣🟣🟣",
    "🟢🟢🟢🟢",
    "🔵🔵🔵🔵",
    "🟡🟡🟡🟡"
  ];

  // One red circle for each mistake used.
  // White circles represent remaining attempts.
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
    // Fallback for browsers where Clipboard API is unavailable.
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
// START / PHILIPPINE MIDNIGHT REFRESH
// -----------------------------

let lastPhilippineDate = getLocalDate();

loadDatabase();

// Refresh when the Philippine calendar date changes. This makes the next
// scheduled puzzle become today's puzzle at 12:00 AM Asia/Manila.
setInterval(() => {
  const currentPhilippineDate = getLocalDate();

  if (currentPhilippineDate !== lastPhilippineDate) {
    lastPhilippineDate = currentPhilippineDate;
    loadDatabase();
  }
}, 30000);

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;

  const currentPhilippineDate = getLocalDate();

  if (currentPhilippineDate !== lastPhilippineDate) {
    lastPhilippineDate = currentPhilippineDate;
    loadDatabase();
  } else {
    renderUpcoming();
  }
});
