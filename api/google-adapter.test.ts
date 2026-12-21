import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

function createAdapter() {
  const rows: unknown[][] = [["Timestamp", "Nama", "Ucapan", "Hubungan dengan pengantin", "Kehadiran", "Bilangan Tetamu"]];
  const notes = new Map<number, string>();
  const cache = new Map<string, string>();
  const faults = { beforeWrite: false, afterWrite: false, busy: false };
  const order: string[] = [];
  let maxRows = 100;
  const sheet = {
    getLastColumn: () => rows[0].length, getLastRow: () => rows.length, getMaxRows: () => maxRows,
    insertRowAfter: () => { maxRows++; },
    getRange: (row: number, column: number, height = 1, width = 1) => ({
      getValues: () => Array.from({ length: height }, (_, index) => Array.from({ length: width }, (_, col) => rows[row - 1 + index]?.[column - 1 + col] ?? "")),
      getDisplayValues: () => [rows[row - 1].map(String)],
      getNotes: () => Array.from({ length: height }, (_, index) => [notes.get(row + index) || ""]),
      getNote: () => notes.get(row) || "",
      setNote: (note: string) => { order.push("note"); notes.set(row, note); },
      setValues: (values: unknown[][]) => {
        if (faults.beforeWrite) { faults.beforeWrite = false; throw new Error("injected pre-write failure"); }
        order.push("write"); rows[row - 1] = values[0];
        if (faults.afterWrite) { faults.afterWrite = false; throw new Error("injected lost acknowledgement"); }
      },
    }),
    getDataRange: () => ({ getValues: () => rows }),
  };
  const context = {
    Date,
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheets: () => [sheet] }), flush: vi.fn(() => { order.push("flush"); }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => "test-secret" }) },
    Utilities: { computeHmacSha256Signature: (text: string, secret: string) => Array.from(createHmac("sha256", secret).update(text).digest()) },
    CacheService: { getScriptCache: () => ({ get: (key: string) => cache.get(key) || null, put: (key: string, value: string) => cache.set(key, value), remove: (key: string) => cache.delete(key) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => !faults.busy, releaseLock: () => { order.push("release"); } }) },
    ContentService: { MimeType: { JSON: "application/json" }, createTextOutput: (text: string) => ({ setMimeType: () => JSON.parse(text) }) },
    console: { error: () => {} },
  };
  const adapter = runInNewContext(readFileSync("docs/google-apps-script-wishes.js", "utf8") + "\n({ doGet, doPost, setup });", context);
  return { rows, notes, faults, order, adapter, submit: (payload: object) => adapter.doPost({
    postData: { contents: JSON.stringify({ submissionId: randomUUID(), writeSecret: "test-secret", ...payload }) },
  }) };
}

describe("prepared Google Sheet RSVP adapter", () => {
  const payload = { name: "Guest", message: "Tahniah!", attendance: "attending", guestCount: 3 };
  it("saves without changing columns and keeps private fields out of public reads", () => {
    const { rows, adapter, submit } = createAdapter();
    const headers = [...rows[0]];
    expect(submit(payload).rsvpSaved).toBe(true);
    expect(rows).toHaveLength(2); expect(rows[0]).toEqual(headers);
    expect(rows[1].slice(1)).toEqual(["Guest", "Tahniah!", "", "Hadir", 3]);
    expect(adapter.doGet().data[0]).toMatchObject({ name: "Guest", message: "Tahniah!" });
    expect(adapter.doGet().data[0]).not.toHaveProperty("guestCount");
  });
  it("replays an identical request and rejects changed payloads", () => {
    const { rows, submit } = createAdapter();
    const body = { ...payload, submissionId: randomUUID() };
    const first = submit(body);
    expect(submit(body)).toEqual(first); expect(rows).toHaveLength(2);
    expect(submit({ ...body, guestCount: 2 }).errorCode).toBe("id_conflict"); expect(rows).toHaveLength(2);
  });
  it("recovers a note-only interrupted write into the same reserved row", () => {
    const { rows, notes, faults, submit } = createAdapter();
    const body = { ...payload, submissionId: randomUUID() }; faults.beforeWrite = true;
    expect(submit(body).success).toBe(false); expect(rows).toHaveLength(1); expect(notes.size).toBe(1);
    expect(submit(body).success).toBe(true); expect(rows).toHaveLength(2);
  });
  it("does not duplicate a saved row after a lost acknowledgement", () => {
    const { rows, faults, submit } = createAdapter();
    const body = { ...payload, submissionId: randomUUID() }; faults.afterWrite = true;
    expect(submit(body).success).toBe(false); expect(submit(body).success).toBe(true); expect(rows).toHaveLength(2);
  });

  it("reconciles an API retry through the real adapter source after a lost upstream response", async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("WISHES_STORAGE_MODE", "google");
    vi.stubEnv("WISHES_ADAPTER_PROTOCOL", "timestamp-note-v1");
    vi.stubEnv("GOOGLE_WISHES_SCRIPT_URL", "https://script.google.com/macros/s/test-only/exec");
    vi.stubEnv("GOOGLE_WISHES_WRITE_SECRET", "test-secret");
    const { rows, adapter } = createAdapter();
    const submissionId = randomUUID();
    let dropResponse = true;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      if (init?.method !== "POST") return Response.json(adapter.doGet({ parameter: { capabilities: "1" } }));
      const saved = adapter.doPost({ postData: { contents: String(init.body) } });
      if (dropResponse) { dropResponse = false; throw new Error("Injected response loss after commit"); }
      return Response.json(saved);
    });
    try {
      const { default: api } = await import("./wishes");
      const send = () => api.fetch(new Request("https://test.invalid/api/wishes", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, submissionId }),
      }));
      expect((await send()).status).toBe(502);
      expect(rows).toHaveLength(2);
      const retry = await send();
      expect(retry.status).toBe(201);
      expect((await retry.json()).submissionId).toBe(submissionId);
      expect(rows).toHaveLength(2);
      expect(adapter.doGet().data).toHaveLength(1);
    } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
  });
  it("flushes the reservation and values before releasing the lock", () => {
    const { order, submit } = createAdapter(); submit(payload);
    expect(order).toEqual(["note", "flush", "write", "flush", "flush", "release"]);
  });
  it("rejects lock contention without mutation", () => {
    const { rows, notes, faults, submit } = createAdapter(); faults.busy = true;
    expect(submit(payload).errorCode).toBe("busy"); expect(rows).toHaveLength(1); expect(notes.size).toBe(0);
  });
  it("does not overwrite data manually changed after receipt creation", () => {
    const { rows, submit } = createAdapter(); const body = { ...payload, submissionId: randomUUID() };
    submit(body); rows[1][1] = "Manually corrected";
    expect(submit(body).errorCode).toBe("storage_conflict"); expect(rows[1][1]).toBe("Manually corrected");
  });
  it("keeps RSVP-only rows private and neutralizes formula strings", () => {
    const { rows, adapter, submit } = createAdapter();
    expect(submit({ name: "=formula", attendance: "not-attending", guestCount: 0 }).success).toBe(true);
    expect(rows[1][1]).toBe("\u200B=formula"); expect(adapter.doGet().data).toEqual([]);
  });
  it.each([{ attendance: "not-attending", guestCount: 2 }, { attendance: "attending", guestCount: 4 }])("rejects invalid RSVP %j without writing", rsvp => {
    const { rows, submit } = createAdapter(); expect(submit({ name: "Guest", ...rsvp }).success).toBe(false); expect(rows).toHaveLength(1);
  });
  it("preserves older wishes after many RSVP-only responses", () => {
    const { adapter, submit } = createAdapter(); submit(payload);
    for (let index = 0; index < 51; index++) submit({ name: `Guest ${index}`, attendance: "not-attending", guestCount: 0 });
    expect(adapter.doGet().data).toHaveLength(1);
  });
  it("setup is read only and missing RSVP headers are not added automatically", () => {
    const { rows, notes, order, adapter, submit } = createAdapter(); adapter.setup(); expect(order).toEqual([]);
    rows[0].pop(); expect(submit(payload).errorCode).toBe("schema_not_ready"); expect(notes.size).toBe(0);
  });
  it("limits new writes but still acknowledges an existing receipt at the limit", () => {
    const { rows, submit } = createAdapter(); const body = { ...payload, submissionId: randomUUID() }; submit(body);
    for (let index = 0; index < 119; index++) expect(submit({ ...payload, name: `Guest ${index}` }).success).toBe(true);
    expect(submit(payload).errorCode).toBe("rate_limited"); expect(submit(body).success).toBe(true); expect(rows).toHaveLength(121);
  });
});
