/**
 * Guestbook adapter for the Google Sheet linked to the wedding wishes form.
 * Paste this entire file into either a spreadsheet-bound or standalone Apps
 * Script project. For a standalone project, set SPREADSHEET_ID_OR_URL below.
 */

const SPREADSHEET_ID_OR_URL = "1mzavMJrpXr9pcX4L-3tayJVsLKmte6U7DjX4DJWF1uE";
const MAX_STORED_WISHES = 5000;
const IDEMPOTENCY_PROTOCOL = "timestamp-note-v1";
const RECEIPT_PREFIX = "RSVP_RECEIPT_V1 ";
const PUBLIC_CACHE_KEY = "public-wishes-v2";

function adapterError_(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function normalizeHeader_(value) {
  return String(value || "").trim().toLowerCase();
}

function getResponseSheet_() {
  const activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const configuredValue = String(SPREADSHEET_ID_OR_URL || "").trim();
  const hasConfiguredValue = configuredValue
    && configuredValue !== "PASTE_RESPONSE_SPREADSHEET_ID_OR_URL_HERE";
  const spreadsheet = activeSpreadsheet || (hasConfiguredValue
    ? configuredValue.startsWith("https://")
      ? SpreadsheetApp.openByUrl(configuredValue)
      : SpreadsheetApp.openById(configuredValue)
    : null);
  if (!spreadsheet) {
    throw new Error("Tetapkan SPREADSHEET_ID_OR_URL untuk Google Sheet respons.");
  }
  const sheet = spreadsheet.getSheets().find((candidate) => {
    const lastColumn = candidate.getLastColumn();
    if (lastColumn === 0) return false;
    const headers = candidate.getRange(1, 1, 1, lastColumn).getDisplayValues()[0]
      .map(normalizeHeader_);
    return headers.includes("nama") && headers.includes("ucapan");
  });
  if (!sheet) throw new Error('Tiada tab dengan lajur "Nama" dan "Ucapan" ditemui.');
  return sheet;
}

function getHeaders_(sheet) {
  return sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(normalizeHeader_);
}

function findHeader_(headers, name) {
  return headers.indexOf(normalizeHeader_(name));
}

function isResponseRow_(row, nameIndex, messageIndex) {
  return Boolean(cleanSingleLine_(row[nameIndex], 80) || cleanMessage_(row[messageIndex]));
}

function getResponseIndexes_(sheet) {
  const headers = getHeaders_(sheet);
  const nameIndex = findHeader_(headers, "Nama");
  const messageIndex = findHeader_(headers, "Ucapan");
  if (nameIndex === -1 || messageIndex === -1) {
    throw new Error("Lajur Nama atau Ucapan tidak ditemui.");
  }
  return { headers, nameIndex, messageIndex };
}

function cleanSingleLine_(value, maxLength) {
  return String(value || "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function cleanMessage_(value) {
  return String(value || "").replace(/[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, 500);
}

function neutralizeFormula_(value) {
  const text = String(value || "");
  return /^[=+\-@]/.test(text) ? `\u200B${text}` : text;
}

function restoreLiteralText_(value) {
  const text = String(value || "");
  return text.startsWith("\u200B") ? text.slice(1) : text;
}

function secretsMatch_(provided) {
  const expected = PropertiesService.getScriptProperties().getProperty("WISHES_WRITE_SECRET") || "";
  const candidate = String(provided || "");
  if (!expected || candidate.length !== expected.length) return false;
  let mismatch = 0;
  for (let index = 0; index < expected.length; index += 1) {
    mismatch |= expected.charCodeAt(index) ^ candidate.charCodeAt(index);
  }
  return mismatch === 0;
}

function json_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

function setup() {
  // Validation only: never compact rows, remove columns or rewrite existing guests.
  const { headers } = getResponseIndexes_(getResponseSheet_());
  if (["Kehadiran", "Bilangan Tetamu"].some((name) => findHeader_(headers, name) === -1)) {
    throw new Error("RSVP columns must already exist; no schema changes were applied.");
  }
}

function capabilities_() {
  return { rsvp: true, idempotency: IDEMPOTENCY_PROTOCOL };
}

function cachedPublic_(value) {
  try {
    const cache = CacheService.getScriptCache();
    if (value !== undefined) { cache.put(PUBLIC_CACHE_KEY, value, 30); return value; }
    return cache.get(PUBLIC_CACHE_KEY);
  } catch { return null; }
}

function doGet(event) {
  try {
    if (event && event.parameter && event.parameter.capabilities === "1") {
      return json_({ success: true, capabilities: capabilities_() });
    }
    const cached = cachedPublic_();
    if (cached) return json_(JSON.parse(cached));
    const sheet = getResponseSheet_();
    const values = sheet.getDataRange().getValues();
    if (values.length < 2) return json_({ success: true, data: [], capabilities: capabilities_() });

    const { headers, nameIndex, messageIndex } = getResponseIndexes_(sheet);
    const relationshipIndex = findHeader_(headers, "Hubungan dengan pengantin");

    const wishes = values.slice(1).map((row, index) => ({ row, rowNumber: index + 2 }))
      .filter(({ row }) => cleanSingleLine_(row[nameIndex], 80) && cleanMessage_(row[messageIndex]))
      .slice(-50)
      .reverse()
      .map(({ row, rowNumber }) => ({
        id: `wish-${rowNumber}`,
        name: cleanSingleLine_(restoreLiteralText_(row[nameIndex]), 80),
        message: cleanMessage_(restoreLiteralText_(row[messageIndex])),
        relationship: relationshipIndex === -1 ? "" : cleanSingleLine_(restoreLiteralText_(row[relationshipIndex]), 80),
        createdAt: row[0] instanceof Date ? row[0].toISOString() : String(row[0] || ""),
      }))
      .filter((wish) => wish.name && wish.message);

    const result = { success: true, data: wishes, capabilities: capabilities_() };
    cachedPublic_(JSON.stringify(result));
    return json_(result);
  } catch (error) {
    console.error("guestbook_read_failed");
    return json_({ success: false, error: "Ucapan belum dapat dimuatkan." });
  }
}

function payloadDigest_(payload) {
  const secret = PropertiesService.getScriptProperties().getProperty("WISHES_WRITE_SECRET");
  return Utilities.computeHmacSha256Signature(JSON.stringify(payload), secret)
    .map((byte) => ((byte + 256) % 256).toString(16).padStart(2, "0")).join("");
}

function getReceipts_(sheet) {
  const count = Math.min(Math.max(sheet.getMaxRows() - 1, 0), MAX_STORED_WISHES);
  if (!count) return [];
  return sheet.getRange(2, 1, count, 1).getNotes().flatMap((row, index) => {
    const line = String(row[0] || "").split("\n").find((entry) => entry.startsWith(RECEIPT_PREFIX));
    if (!line) return [];
    try { return [{ ...JSON.parse(line.slice(RECEIPT_PREFIX.length)), rowNumber: index + 2 }]; }
    catch { throw adapterError_("storage_conflict"); }
  });
}

function admitWrite_() {
  // Shared, lock-protected best-effort burst guard; cache eviction can reset it.
  const cache = CacheService.getScriptCache();
  const minute = Math.floor(Date.now() / 60000);
  const key = `rsvp-write-minute-${minute}`;
  const count = Number(cache.get(key) || 0);
  if (count >= 120) throw adapterError_("rate_limited");
  cache.put(key, String(count + 1), 90);
}

function savedResponse_(submissionId, payload, rowNumber, timestamp) {
  return json_({ success: true, rsvpSaved: payload.attendance !== undefined,
    submissionId, protocol: IDEMPOTENCY_PROTOCOL,
    data: { id: `wish-${rowNumber}`, name: payload.name, message: payload.message,
      relationship: payload.relationship, createdAt: timestamp.toISOString() } });
}

function doPost(event) {
  try {
    const payload = JSON.parse(event.postData.contents || "{}");
    if (!secretsMatch_(payload.writeSecret)) throw new Error("Unauthorized guestbook write");
    const submissionId = String(payload.submissionId || "").toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(submissionId)) {
      throw adapterError_("invalid_input");
    }
    if (typeof payload.name !== "string" || payload.name.length > 80
      || (payload.message !== undefined && (typeof payload.message !== "string" || payload.message.length > 500))
      || (payload.relationship !== undefined && (typeof payload.relationship !== "string" || payload.relationship.length > 80))) {
      throw adapterError_("invalid_input");
    }
    const name = cleanSingleLine_(payload.name, 80);
    const message = cleanMessage_(payload.message);
    const relationship = cleanSingleLine_(payload.relationship, 80);
    const hasRsvp = payload.attendance !== undefined || payload.guestCount !== undefined;
    if (hasRsvp) {
      const validAttendance = payload.attendance === "attending"
        && Number.isInteger(payload.guestCount) && payload.guestCount >= 1 && payload.guestCount <= 3;
      const validDecline = payload.attendance === "not-attending" && payload.guestCount === 0;
      if (!validAttendance && !validDecline) throw new Error("RSVP tidak sah.");
    }
    if (!name || (!hasRsvp && !message)) throw new Error("Nama dan ucapan diperlukan.");
    const canonical = { name, message, relationship,
      ...(hasRsvp ? { attendance: payload.attendance, guestCount: payload.guestCount } : {}) };
    const digest = payloadDigest_(canonical);

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(3000)) throw adapterError_("busy");
    try {
      const sheet = getResponseSheet_();
      const { headers, nameIndex, messageIndex } = getResponseIndexes_(sheet);
      if (relationship && findHeader_(headers, "Hubungan dengan pengantin") === -1) throw adapterError_("schema_not_ready");
      if (hasRsvp && ["Kehadiran", "Bilangan Tetamu"].some((header) => findHeader_(headers, header) === -1)) {
        throw adapterError_("schema_not_ready");
      }
      const receipts = getReceipts_(sheet);
      const matches = receipts.filter((receipt) => receipt.id === submissionId);
      if (matches.length > 1) throw adapterError_("storage_conflict");
      const receipt = matches[0];
      if (receipt && receipt.digest !== digest) throw adapterError_("id_conflict");
      const rowNumber = receipt ? receipt.rowNumber
        : Math.max(sheet.getLastRow(), ...receipts.map((entry) => entry.rowNumber), 1) + 1;
      if (rowNumber > MAX_STORED_WISHES + 1) throw adapterError_("storage_full");
      if (rowNumber > sheet.getMaxRows()) sheet.insertRowAfter(sheet.getMaxRows());

      if (receipt) {
        const stored = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
        if (stored.some((value) => value !== "")) {
          const relationshipIndex = findHeader_(headers, "Hubungan dengan pengantin");
          const saved = { name: restoreLiteralText_(stored[nameIndex]), message: restoreLiteralText_(stored[messageIndex]),
            relationship: relationshipIndex === -1 ? "" : restoreLiteralText_(stored[relationshipIndex]),
            ...(hasRsvp ? { attendance: stored[findHeader_(headers, "Kehadiran")] === "Hadir" ? "attending" : "not-attending",
              guestCount: stored[findHeader_(headers, "Bilangan Tetamu")] } : {}) };
          if (payloadDigest_(saved) !== digest || !(stored[0] instanceof Date)) throw adapterError_("storage_conflict");
          return savedResponse_(submissionId, canonical, rowNumber, stored[0]);
        }
      }

      admitWrite_();
      const row = new Array(headers.length).fill("");
      const relationshipIndex = findHeader_(headers, "Hubungan dengan pengantin");
      row[0] = new Date();
      row[nameIndex] = neutralizeFormula_(name);
      row[messageIndex] = neutralizeFormula_(message);
      if (relationshipIndex !== -1) row[relationshipIndex] = neutralizeFormula_(relationship);
      if (hasRsvp) {
        row[findHeader_(headers, "Kehadiran")] = payload.attendance === "attending" ? "Hadir" : "Tidak hadir";
        row[findHeader_(headers, "Bilangan Tetamu")] = payload.guestCount;
      }
      if (!receipt) {
        const cell = sheet.getRange(rowNumber, 1);
        const note = cell.getNote();
        cell.setNote(`${note ? `${note}\n` : ""}${RECEIPT_PREFIX}${JSON.stringify({ id: submissionId, digest })}`);
        // Reserve the row durably first; retry repairs a note-only interrupted write.
        SpreadsheetApp.flush();
      }
      sheet.getRange(rowNumber, 1, 1, row.length).setValues([row]);
      SpreadsheetApp.flush();
      try { CacheService.getScriptCache().remove(PUBLIC_CACHE_KEY); } catch { /* Public cache expires in 30 seconds. */ }
      return savedResponse_(submissionId, canonical, rowNumber, row[0]);
    } finally {
      try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
    }
  } catch (error) {
    const code = error.code || "storage_unavailable";
    console.error("rsvp_write_failed", code);
    return json_({ success: false, error: "Ucapan tidak dapat dihantar.", errorCode: code });
  }
}
