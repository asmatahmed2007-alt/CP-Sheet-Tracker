const $ = (selector) => document.querySelector(selector);
const trackerView = $("#tracker-view");
const settingsView = $("#settings-view");
let elapsedMilliseconds = 0;
let timerId = null;
const DRAFT_KEY = "entryDraft";
const DRAFT_FIELDS = ["problem", "date", "tags", "difficulty", "submissions", "verdict", "notes"];

function pad(number) { return String(number).padStart(2, "0"); }
function elapsedSeconds() { return Math.floor(elapsedMilliseconds / 1000); }
function displayTime() { const seconds = elapsedSeconds(); $("#timer-value").textContent = `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`; }
function formatDuration() { const seconds = elapsedSeconds(); if (seconds < 60) return `${seconds} sec`; const minutes = Math.floor(seconds / 60); const remainder = seconds % 60; return remainder ? `${minutes} min ${remainder} sec` : `${minutes} min`; }
function setMessage(text, success = false, target = "#message") { const node = $(target); node.textContent = text; node.classList.toggle("success", success); }

function currentDraft() {
  return Object.fromEntries(DRAFT_FIELDS.map((field) => [field, $(`#${field}`).value]));
}

function saveDraft() {
  // localStorage is synchronous: a popup can close immediately after an input
  // event without interrupting the draft write.
  localStorage.setItem(DRAFT_KEY, JSON.stringify(currentDraft()));
}

function loadDraft() {
  const savedDraft = localStorage.getItem(DRAFT_KEY);
  if (savedDraft) {
    const draft = JSON.parse(savedDraft);
    DRAFT_FIELDS.forEach((field) => { if (draft[field] !== undefined) $(`#${field}`).value = draft[field]; });
    return Boolean(draft.problem);
  }
  $("#date").value = new Date().toLocaleDateString("en-CA");
  return false;
}

function timerMessage(type) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type }, (result) => {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
      if (!result?.ok) return reject(new Error(result?.error || "Could not update the timer."));
      resolve(result.timer);
    });
  });
}

function renderTimer(timer) {
  const updateDisplay = () => {
    elapsedMilliseconds = timer.elapsedMs + (timer.running && timer.startedAt ? Date.now() - timer.startedAt : 0);
    displayTime();
  };
  updateDisplay();
  clearInterval(timerId);
  timerId = timer.running ? setInterval(updateDisplay, 250) : null;
  $("#timer-toggle").textContent = timer.running ? "Pause" : "Start";
}

$("#timer-toggle").addEventListener("click", async () => {
  const type = timerId ? "pause-timer" : "start-timer";
  renderTimer(await timerMessage(type));
});
$("#timer-reset").addEventListener("click", async () => renderTimer(await timerMessage("reset-timer")));

function showSettings(show) { trackerView.hidden = show; settingsView.hidden = !show; }
$("#settings-toggle").addEventListener("click", () => showSettings(true));
$("#back").addEventListener("click", () => showSettings(false));

async function loadSettings() {
  const settings = await chrome.storage.sync.get({ sheetUrl: "", sheetName: "Sheet1", appsScriptUrl: "", accessKey: "" });
  $("#sheet-url").value = settings.sheetUrl;
  $("#sheet-name").value = settings.sheetName;
  $("#apps-script-url").value = settings.appsScriptUrl;
  $("#access-key").value = settings.accessKey;
}

$("#settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const sheetUrl = $("#sheet-url").value.trim();
  if (!/docs\.google\.com\/spreadsheets\/d\//.test(sheetUrl)) return setMessage("Paste a valid Google Sheets URL.", false, "#settings-message");
  const appsScriptUrl = $("#apps-script-url").value.trim();
  const accessKey = $("#access-key").value.trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\//.test(appsScriptUrl)) return setMessage("Paste a valid Apps Script Web App URL.", false, "#settings-message");
  if (!accessKey) return setMessage("Enter your access key.", false, "#settings-message");
  await chrome.storage.sync.set({ sheetUrl, sheetName: $("#sheet-name").value.trim() || "Sheet1", appsScriptUrl, accessKey });
  setMessage("Settings saved.", true, "#settings-message");
});

function codeforcesProblem(url) {
  const match = url.match(/codeforces\.com\/(?:contest|gym)\/(\d+)\/problem\/([A-Z][A-Z0-9]*)/i)
    || url.match(/codeforces\.com\/problemset\/problem\/(\d+)\/([A-Z][A-Z0-9]*)/i);
  return match && { contestId: match[1], index: match[2].toUpperCase() };
}

async function detectProblem() {
  const parsed = codeforcesProblem($("#problem").value.trim());
  if (!parsed) return setMessage("Paste a Codeforces problem URL, or enter the name manually.");
  $("#detect").disabled = true;
  $("#cf-status").textContent = "Looking up Codeforces…";
  try {
    const response = await fetch(`https://codeforces.com/api/problemset.problems?lang=en`);
    const data = await response.json();
    const problem = data.result.problems.find((item) => String(item.contestId) === parsed.contestId && item.index === parsed.index);
    if (!problem) throw new Error("Problem not found. You can still enter it manually.");
    $("#problem").value = `${parsed.contestId}${parsed.index} — ${problem.name}`;
    $("#tags").value = problem.tags.join(", ");
    $("#difficulty").value = problem.rating || "";
    $("#cf-status").textContent = problem.rating ? "Codeforces details filled in." : "Problem found; Codeforces has no rating for it.";
    setMessage("");
    saveDraft();
  } catch (error) { $("#cf-status").textContent = error.message; } finally { $("#detect").disabled = false; }
}
$("#detect").addEventListener("click", detectProblem);
$("#problem").addEventListener("change", () => { if (codeforcesProblem($("#problem").value)) detectProblem(); });
DRAFT_FIELDS.forEach((field) => {
  $(`#${field}`).addEventListener("input", () => { saveDraft(); });
  $(`#${field}`).addEventListener("change", () => { saveDraft(); });
});

$("#entry-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const { sheetUrl, sheetName } = await chrome.storage.sync.get({ sheetUrl: "", sheetName: "Sheet1" });
  if (!sheetUrl) { showSettings(true); return setMessage("Add your sheet link first.", false, "#settings-message"); }
  const save = $("#save"); save.disabled = true; setMessage("Saving…", true);
  const values = [$("#date").value.replaceAll("-", "/"), $("#tags").value.trim(), $("#problem").value.trim(), $("#difficulty").value.trim(), formatDuration(), $("#submissions").value || "1", $("#verdict").value, $("#notes").value.trim()];
  chrome.runtime.sendMessage({ type: "save-entry", payload: { sheetUrl, sheetName, values } }, async (result) => {
    save.disabled = false;
    if (chrome.runtime.lastError) return setMessage(chrome.runtime.lastError.message);
    if (!result?.ok) return setMessage(result?.error || "Could not save the entry.");
    setMessage(`Saved to row ${result.row}.`, true);
    $("#notes").value = ""; $("#problem").value = ""; $("#tags").value = ""; $("#difficulty").value = ""; $("#submissions").value = "1";
    localStorage.removeItem(DRAFT_KEY);
    renderTimer(await timerMessage("reset-timer"));
  });
});

async function initialize() {
  await loadSettings();
  const hasProblemDraft = loadDraft();
  timerMessage("get-timer").then(renderTimer).catch((error) => setMessage(error.message));
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab?.url && codeforcesProblem(tab.url) && !hasProblemDraft) {
    $("#problem").value = tab.url;
    detectProblem();
  }
}

initialize();
