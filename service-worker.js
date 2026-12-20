const TIMER_ALARM = "practice-timer";
const TIMER_DEFAULTS = { timerRunning: false, timerStartedAt: null, timerElapsedMs: 0 };

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "get-timer") {
    getTimer().then(
      (timer) => sendResponse({ ok: true, timer }),
      (error) => sendResponse({ ok: false, error: error.message }),
    );
    return true;
  }

  if (message.type === "start-timer") {
    startTimer().then(
      (timer) => sendResponse({ ok: true, timer }),
      (error) => sendResponse({ ok: false, error: error.message }),
    );
    return true;
  }

  if (message.type === "pause-timer") {
    pauseTimer().then(
      (timer) => sendResponse({ ok: true, timer }),
      (error) => sendResponse({ ok: false, error: error.message }),
    );
    return true;
  }

  if (message.type === "reset-timer") {
    resetTimer().then(
      (timer) => sendResponse({ ok: true, timer }),
      (error) => sendResponse({ ok: false, error: error.message }),
    );
    return true;
  }

  if (message.type === "save-entry") {
    saveEntry(message.payload).then(
      (result) => sendResponse({ ok: true, ...result }),
      (error) => sendResponse({ ok: false, error: error.message }),
    );
    return true;
  }
});

// The timestamp is the source of truth, so elapsed time stays accurate even if
// Chrome stops the MV3 service worker or the popup has been closed for hours.
async function getTimer() {
  const state = await chrome.storage.local.get(TIMER_DEFAULTS);
  const elapsedMs = state.timerElapsedMs + (state.timerRunning && state.timerStartedAt
    ? Date.now() - state.timerStartedAt
    : 0);
  return { running: state.timerRunning, elapsedMs, startedAt: state.timerStartedAt };
}

async function startTimer() {
  const timer = await getTimer();
  if (!timer.running) {
    await chrome.storage.local.set({
      timerRunning: true,
      timerStartedAt: Date.now(),
      timerElapsedMs: timer.elapsedMs,
    });
    // Keeps a lightweight background wake-up registered while the timer runs.
    await chrome.alarms.create(TIMER_ALARM, { periodInMinutes: 0.5 });
  }
  return getTimer();
}

async function pauseTimer() {
  const timer = await getTimer();
  await chrome.storage.local.set({
    timerRunning: false,
    timerStartedAt: null,
    timerElapsedMs: timer.elapsedMs,
  });
  await chrome.alarms.clear(TIMER_ALARM);
  return { running: false, elapsedMs: timer.elapsedMs, startedAt: null };
}

async function resetTimer() {
  await chrome.storage.local.set({
    timerRunning: false,
    timerStartedAt: null,
    timerElapsedMs: 0,
  });
  await chrome.alarms.clear(TIMER_ALARM);
  return { running: false, elapsedMs: 0, startedAt: null };
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === TIMER_ALARM) getTimer();
});

function sheetIdFromUrl(url) {
  const match = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (!match) throw new Error("The Sheet link does not look valid. Paste the full Google Sheets URL.");
  return match[1];
}

function escapeSheetName(name) {
  return `'${name.replace(/'/g, "''")}'`;
}

async function saveEntry({ sheetUrl, sheetName, values }) {
  const spreadsheetId = sheetIdFromUrl(sheetUrl);
  const settings = await chrome.storage.sync.get({ appsScriptUrl: "", accessKey: "" });
  if (!settings.appsScriptUrl) {
    throw new Error("Open Settings and paste your Apps Script Web App URL first.");
  }

  const response = await fetch(settings.appsScriptUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({
      spreadsheetId,
      sheetName: sheetName || "Sheet1",
      values,
      accessKey: settings.accessKey
    })
  });

  const result = await response.json();
  if (!result.ok) throw new Error(result.error || "Could not save the entry.");
  return { row: result.row };
}
