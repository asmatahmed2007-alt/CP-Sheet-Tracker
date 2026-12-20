const ACCESS_KEY = "CHANGE_THIS_TO_A_LONG_RANDOM_SECRET";

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents || "{}");
    if (data.accessKey !== ACCESS_KEY) {
      return json({ ok: false, error: "Access key is incorrect." });
    }
    if (!data.spreadsheetId || !Array.isArray(data.values) || data.values.length !== 8) {
      return json({ ok: false, error: "Missing spreadsheet or entry data." });
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const ss = SpreadsheetApp.openById(data.spreadsheetId);
      const sheet = ss.getSheetByName(data.sheetName || "Sheet1");
      if (!sheet) return json({ ok: false, error: "Tab not found. Check the tab name." });

      const lastRow = Math.max(sheet.getLastRow(), 1);
      const rows = sheet.getRange(2, 1, Math.max(lastRow - 1, 1), 8).getDisplayValues();
      let targetRow = 2;
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].every(cell => String(cell).trim() === "")) {
          targetRow = i + 2;
          break;
        }
        targetRow = i + 3;
      }
      sheet.getRange(targetRow, 1, 1, 8).setValues([data.values]);
      return json({ ok: true, row: targetRow });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return json({ ok: false, error: String(err.message || err) });
  }
}

function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
