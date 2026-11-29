
/* =========================================
   PH CINEMA CONNECTIONS
   Main Game Script
========================================= */


/* =========================================
   GAME VARIABLES
========================================= */

let currentPuzzle = null;

let tiles = [];

let selected = [];

let solved = [];

let revealedHints = new Set();

let mistakes = 4;

let gameFinished = false;


/* =========================================
   DOM ELEMENTS
========================================= */

const board = document.getElementById("board");

const message = document.getElementById("message");

const submitBtn = document.getElementById("submitBtn");

const solvedGroups = document.getElementById("solvedGroups");

const gameOver = document.getElementById("gameOver");

const mistakeDots = document.getElementById("mistakeDots");

const revealedHintsContainer =
    document.getElementById("revealedHints");

const availableHintsContainer =
    document.getElementById("availableHints");

const hintsRemaining =
    document.getElementById("hintsRemaining");

const puzzleNumber =
    document.getElementById("puzzleNumber");

const puzzleDate =
    document.getElementById("puzzleDate");


/* =========================================
   LOAD DATABASE
========================================= */

async function loadDatabase() {

    try {

        const response = await fetch("./connections.json", {
            cache: "no-store"
        });

        if (!response.ok) {
            throw new Error(
                "Could not load connections.json"
            );
        }

        const data = await response.json();

        if (!Array.isArray(data.puzzles)) {
            throw new Error(
                "Invalid database format."
            );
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

        puzzleNumber.textContent =
            `PUZZLE #${String(
                currentPuzzle.puzzle_number
            ).padStart(3, "0")}`;

        puzzleDate.textContent =
            formatDate(currentPuzzle.date);

        startGame();

    } catch (error) {

        console.error(error);

        board.innerHTML = "";

        message.textContent =
            "Unable to load today's puzzle. Please try again.";

    }

}


/* =========================================
   DATE FUNCTIONS
========================================= */

function getLocalDate() {

    const now = new Date();

    const year = now.getFullYear();

    const month = String(
        now.getMonth() + 1
    ).padStart(2, "0");

    const day = String(
        now.getDate()
    ).padStart(2, "0");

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


/* =========================================
   VALIDATE PUZZLE
========================================= */

function validatePuzzle(puzzle) {

    if (
        !Array.isArray(puzzle.categories) ||
        puzzle.categories.length !== 4
    ) {

        throw new Error(
            "Puzzle must have exactly four categories."
        );

    }

    puzzle.categories.forEach(category => {

        if (
            !Array.isArray(category.answers) ||
            category.answers.length !== 4
        ) {

            throw new Error(
                "Each category must contain four answers."
            );

        }

        if (
            typeof category.category !== "string" ||
            !category.category.trim()
        ) {

            throw new Error(
                "Each category needs a category name."
            );

        }

    });

    const allAnswers = puzzle.categories.flatMap(
        category => category.answers
    );

    if (new Set(allAnswers).size !== 16) {

        throw new Error(
            "All 16 film titles must be unique."
        );

    }

}


/* =========================================
   SHUFFLE FUNCTION
========================================= */

function shuffle(array) {

    const result = [...array];

    for (
        let i = result.length - 1;
        i > 0;
        i--
    ) {

        const j = Math.floor(
            Math.random() * (i + 1)
        );

        [result[i], result[j]] =
            [result[j], result[i]];

    }

    return result;

}


/* =========================================
   START GAME
========================================= */

function startGame() {

    if (!currentPuzzle) return;

    tiles = shuffle(

        currentPuzzle.categories.flatMap(
            (category, categoryIndex) =>

                category.answers.map(answer => ({

                    answer: answer,

                    groupIndex: categoryIndex

                }))

        )

    );

    selected = [];

    solved = [];

    revealedHints = new Set();

    mistakes = 4;

    gameFinished = false;

    solvedGroups.innerHTML = "";

    board.innerHTML = "";

    gameOver.classList.add("hidden");

    message.textContent =
        "Select four films and submit.";

    updateMistakes();

    renderBoard();

    renderHints();

    document.getElementById("shuffleBtn").disabled = false;

    document.getElementById("deselectBtn").disabled = false;

}


/* =========================================
   RENDER GAME BOARD
========================================= */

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


/* =========================================
   SELECT / DESELECT TILE
========================================= */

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


/* =========================================
   CHECK ANSWER
========================================= */

function checkAnswer() {

    if (
        selected.length !== 4 ||
        gameFinished
    ) return;


    const groupIndexes = selected.map(
        index => tiles[index].groupIndex
    );


    const allSame = groupIndexes.every(
        index => index === groupIndexes[0]
    );


    if (allSame) {

        const groupIndex = groupIndexes[0];

        if (solved.includes(groupIndex)) return;


        // CORRECT ANSWER

        solved.push(groupIndex);

        showSolvedGroup(groupIndex);


        // REMOVE ANSWERS FROM BOARD

        tiles = tiles.filter(
            tile => tile.groupIndex !== groupIndex
        );


        selected = [];


        // UPDATE HINTS

        renderHints();


        message.textContent =
            "Correct! You found a connection.";


        renderBoard();


        // CHECK WIN

        if (solved.length === 4) {

            finishGame(true);

        }

    } else {

        // WRONG ANSWER

        mistakes--;

        updateMistakes();


        const counts = {};

        groupIndexes.forEach(index => {

            counts[index] =
                (counts[index] || 0) + 1;

        });


        const oneAway =
            Object.values(counts).includes(3);


        message.textContent = oneAway
            ? "One away!"
            : "Not quite. Try again.";


        selected = [];

        renderBoard();


        if (mistakes <= 0) {

            finishGame(false);

        }

    }

}


/* =========================================
   UPDATE MISTAKE DOTS
========================================= */

function updateMistakes() {

    const dots = mistakeDots.querySelectorAll("span");

    dots.forEach((dot, index) => {

        dot.classList.toggle(
            "used",
            index >= mistakes
        );

    });

}


/* =========================================
   SHOW SOLVED CATEGORY
========================================= */

function showSolvedGroup(groupIndex) {

    const group =
        currentPuzzle.categories[groupIndex];


    const card = document.createElement("div");

    card.className =
        `solved-group ${group.color || ""}`;


    const title = document.createElement("h3");

    title.textContent = group.category;


    const answers = document.createElement("p");

    answers.textContent =
        group.answers.join(" • ");


    card.appendChild(title);

    card.appendChild(answers);


    solvedGroups.appendChild(card);

}


/* =========================================
   HINT SYSTEM
========================================= */

function renderHints() {

    revealedHintsContainer.innerHTML = "";

    availableHintsContainer.innerHTML = "";


    // DISPLAY FOUND AND REVEALED CATEGORIES

    currentPuzzle.categories.forEach(
        (group, index) => {

            const isSolved =
                solved.includes(index);

            const isRevealed =
                revealedHints.has(index);


            if (!isSolved && !isRevealed) {
                return;
            }


            const card = document.createElement("div");

            card.className = isSolved
                ? "hint-revealed found"
                : "hint-revealed";


            const status = document.createElement("span");

            status.textContent = isSolved
                ? "✓ CATEGORY FOUND"
                : "HINT REVEALED";


            const title = document.createElement("strong");

            title.textContent = group.category;


            card.appendChild(status);

            card.appendChild(title);


            revealedHintsContainer.appendChild(card);

        }
    );


    // DISPLAY AVAILABLE HINTS

    currentPuzzle.categories.forEach(
        (group, index) => {

            if (
                solved.includes(index) ||
                revealedHints.has(index)
            ) {

                return;

            }


            const button = document.createElement("button");

            button.type = "button";

            button.className = "hint-button";


            const label = document.createElement("span");

            label.textContent = "REVEAL HINT";


            const arrow = document.createElement("span");

            arrow.textContent = "↗";


            button.appendChild(label);

            button.appendChild(arrow);


            button.disabled = gameFinished;


            button.addEventListener("click", () => {

                revealHint(index);

            });


            availableHintsContainer.appendChild(button);

        }
    );


    // UPDATE COUNTER

    const remaining =
        currentPuzzle.categories.filter(
            (group, index) =>

                !solved.includes(index) &&
                !revealedHints.has(index)

        ).length;


    hintsRemaining.textContent =
        `${remaining} / 4`;


    // EMPTY STATE

    if (remaining === 0) {

        const empty = document.createElement("div");

        empty.className = "no-hints";

        empty.textContent =
            "All categories have been revealed!";

        availableHintsContainer.appendChild(empty);

    }

}


/* =========================================
   REVEAL ONE HINT
========================================= */

function revealHint(index) {

    if (gameFinished) return;

    if (
        solved.includes(index) ||
        revealedHints.has(index)
    ) return;


    revealedHints.add(index);


    renderHints();


    message.textContent =
        "A category hint has been revealed.";

}


/* =========================================
   FINISH GAME
========================================= */

function finishGame(won) {

    gameFinished = true;


    renderBoard();

    renderHints();


    gameOver.classList.remove("hidden");


    document.getElementById("gameOverTitle").textContent =
        won ? "Perfect!" : "Game Over!";


    document.getElementById("gameOverText").textContent =
        won
            ? `You solved Puzzle #${currentPuzzle.puzzle_number}!`
            : "You ran out of attempts. Better luck next time!";


    message.textContent = won
        ? "You know your Philippine cinema!"
        : "Game over!";


    submitBtn.disabled = true;

    document.getElementById("shuffleBtn").disabled = true;

    document.getElementById("deselectBtn").disabled = true;

}


/* =========================================
   REVEAL ALL ANSWERS
========================================= */

function revealAnswers() {

    if (!currentPuzzle) return;


    currentPuzzle.categories.forEach(
        (group, index) => {

            if (!solved.includes(index)) {

                solved.push(index);

                showSolvedGroup(index);

            }

        }
    );


    tiles = [];

    selected = [];

    gameFinished = true;


    renderBoard();

    renderHints();


    gameOver.classList.add("hidden");

    submitBtn.disabled = true;

    message.textContent =
        "All connections revealed.";

}


/* =========================================
   SHUFFLE BUTTON
========================================= */

document.getElementById("shuffleBtn")
    .addEventListener("click", () => {

        if (gameFinished) return;

        tiles = shuffle(tiles);

        selected = [];

        renderBoard();

    });


/* =========================================
   DESELECT BUTTON
========================================= */

document.getElementById("deselectBtn")
    .addEventListener("click", () => {

        if (gameFinished) return;

        selected = [];

        renderBoard();

    });


/* =========================================
   SUBMIT BUTTON
========================================= */

submitBtn.addEventListener(
    "click",
    checkAnswer
);


/* =========================================
   REVEAL BUTTON
========================================= */

document.getElementById("revealBtn")
    .addEventListener(
        "click",
        revealAnswers
    );


/* =========================================
   RESTART BUTTON
========================================= */

document.getElementById("restartBtn")
    .addEventListener(
        "click",
        startGame
    );


/* =========================================
   NO PUZZLE AVAILABLE
========================================= */

function showUnavailable() {

    board.innerHTML = "";

    solvedGroups.innerHTML = "";

    revealedHintsContainer.innerHTML = "";

    availableHintsContainer.innerHTML = "";

    message.textContent =
        "No puzzle available for today. Please check back tomorrow.";

    hintsRemaining.textContent = "0 / 4";

    submitBtn.disabled = true;

    document.getElementById("shuffleBtn").disabled = true;

    document.getElementById("deselectBtn").disabled = true;

}


/* =========================================
   INITIALIZE GAME
========================================= */

loadDatabase();
