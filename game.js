

let currentPuzzle = null;
let tiles = [];
let selected = [];
let solved = [];
let mistakes = 4;
let gameFinished = false;

// DOM ELEMENTS
const board = document.getElementById("board");
const message = document.getElementById("message");
const submitBtn = document.getElementById("submitBtn");
const solvedGroups = document.getElementById("solvedGroups");
const gameOver = document.getElementById("gameOver");
const mistakeDots = document.getElementById("mistakeDots");


async function loadDatabase() {
    try {
        const response = await fetch("data/connections.json", {
            cache: "no-store"
        });

        if (!response.ok) {
            throw new Error("Unable to load puzzle database.");
        }

        const data = await response.json();

        if (!Array.isArray(data.puzzles)) {
            throw new Error("Invalid database format.");
        }

        const today = getLocalDate();

        currentPuzzle = data.puzzles.find(
            puzzle => puzzle.date === today
        );

        if (!currentPuzzle) {
            showUnavailable();
            return;
        }

        validatePuzzle(currentPuzzle);

        document.getElementById("puzzleNumber").textContent =
            `PUZZLE #${String(currentPuzzle.puzzle_number).padStart(3, "0")}`;

        document.getElementById("puzzleDate").textContent =
            formatDate(currentPuzzle.date);

        startGame();

    } catch (error) {
        console.error(error);

        board.innerHTML = "";
        message.textContent =
            "Unable to load today's puzzle. Please try again.";
    }
}

function getLocalDate() {
    const now = new Date();

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

function formatDate(date) {
    const parsed = new Date(`${date}T00:00:00`);

    return parsed.toLocaleDateString("en-PH", {
        month: "long",
        day: "numeric",
        year: "numeric"
    });
}

function validatePuzzle(puzzle) {
    if (!Array.isArray(puzzle.categories) ||
        puzzle.categories.length !== 4) {
        throw new Error("Puzzle must contain four categories.");
    }

    puzzle.categories.forEach(category => {
        if (!Array.isArray(category.answers) ||
            category.answers.length !== 4) {
            throw new Error("Every category must contain four answers.");
        }
    });

    const allAnswers = puzzle.categories.flatMap(
        category => category.answers
    );

    if (new Set(allAnswers).size !== 16) {
        throw new Error("All 16 answers must be unique.");
    }
}

function shuffle(array) {
    const result = [...array];

    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));

        [result[i], result[j]] =
            [result[j], result[i]];
    }

    return result;
}


function startGame() {
    if (!currentPuzzle) return;

    tiles = shuffle(
        currentPuzzle.categories.flatMap(
            (category, categoryIndex) =>
                category.answers.map(answer => ({
                    answer,
                    groupIndex: categoryIndex
                }))
        )
    );

    selected = [];
    solved = [];
    mistakes = 4;
    gameFinished = false;

    solvedGroups.innerHTML = "";
    gameOver.classList.add("hidden");

    message.textContent = "Select four films and submit.";

    updateMistakes();
    renderBoard();
}


function renderBoard() {
    board.innerHTML = "";

    tiles.forEach((tile, index) => {
        const button = document.createElement("button");

        button.type = "button";
        button.className = "tile";
        button.textContent = tile.answer;

        if (selected.includes(index)) {
            button.classList.add("selected");
        }

        button.disabled = gameFinished;

        button.addEventListener("click", () => {
            selectTile(index);
        });

        board.appendChild(button);
    });

    submitBtn.disabled =
        selected.length !== 4 || gameFinished;
}

function selectTile(index) {
    if (gameFinished) return;

    if (selected.includes(index)) {
        selected = selected.filter(
            selectedIndex => selectedIndex !== index
        );
    } else {
        if (selected.length >= 4) return;

        selected.push(index);
    }

    renderBoard();
}

function checkAnswer() {
    if (selected.length !== 4 || gameFinished) return;

    const groupIndexes = selected.map(
        index => tiles[index].groupIndex
    );

    const allSame = groupIndexes.every(
        index => index === groupIndexes[0]
    );

    if (allSame && !solved.includes(groupIndexes[0])) {

        const groupIndex = groupIndexes[0];

        solved.push(groupIndex);

        showSolvedGroup(groupIndex);

        tiles = tiles.filter(
            tile => tile.groupIndex !== groupIndex
        );

        selected = [];

        message.textContent = "Correct! You found a connection.";

        renderBoard();

        if (solved.length === 4) {
            finishGame(true);
        }

    } else {

        mistakes--;

        updateMistakes();

        const counts = {};

        groupIndexes.forEach(index => {
            counts[index] = (counts[index] || 0) + 1;
        });

        const oneAway = Object.values(counts).includes(3);

        message.textContent = oneAway
            ? "Isang mali"
            : "Mali.";

        selected = [];

        renderBoard();

        if (mistakes === 0) {
            finishGame(false);
        }
    }
}


function updateMistakes() {
    const dots = mistakeDots.querySelectorAll("span");

    dots.forEach((dot, index) => {
        dot.classList.toggle("used", index >= mistakes);
    });
}


function showSolvedGroup(groupIndex) {
    const group = currentPuzzle.categories[groupIndex];

    const card = document.createElement("div");

    card.className = `solved-group ${group.color}`;

    const title = document.createElement("h3");
    title.textContent = group.category;

    const answers = document.createElement("p");
    answers.textContent = group.answers.join(" • ");

    card.appendChild(title);
    card.appendChild(answers);

    solvedGroups.appendChild(card);
}

function finishGame(won) {
    gameFinished = true;

    renderBoard();

    gameOver.classList.remove("hidden");

    document.getElementById("gameOverTitle").textContent =
        won ? "Perfect!" : "Game Over!";

    document.getElementById("gameOverText").textContent =
        won
            ? `You solved Puzzle #${currentPuzzle.puzzle_number}!`
            : "You ran out of attempts. You can reveal the answers below.";

    message.textContent = won
        ? "You know your Philippine cinema!"
        : "Better luck next time!";

    submitBtn.disabled = true;
}

function revealAnswers() {
    currentPuzzle.categories.forEach((group, index) => {
        if (!solved.includes(index)) {
            showSolvedGroup(index);
            solved.push(index);
        }
    });

    gameFinished = true;

    board.innerHTML = "";
    gameOver.classList.add("hidden");

    message.textContent = "All connections revealed.";
    submitBtn.disabled = true;
}

document.getElementById("shuffleBtn")
    .addEventListener("click", () => {

        if (gameFinished) return;

        tiles = shuffle(tiles);
        selected = [];

        renderBoard();
    });

document.getElementById("deselectBtn")
    .addEventListener("click", () => {

        if (gameFinished) return;

        selected = [];

        renderBoard();
    });

submitBtn.addEventListener("click", checkAnswer);

document.getElementById("revealBtn")
    .addEventListener("click", revealAnswers);

document.getElementById("restartBtn")
    .addEventListener("click", startGame);


function showUnavailable() {
    board.innerHTML = "";
    solvedGroups.innerHTML = "";

    message.textContent =
        "No puzzle available for today. Please check back tomorrow.";

    submitBtn.disabled = true;

    document.getElementById("shuffleBtn").disabled = true;
    document.getElementById("deselectBtn").disabled = true;
}


loadDatabase();
