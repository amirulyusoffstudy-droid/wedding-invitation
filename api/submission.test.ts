// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSubmissionId } from "../src/utils/submission";

describe("RSVP retry identifiers", () => {
  beforeEach(() => { localStorage.clear(); vi.stubGlobal("crypto", webcrypto); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it("reuses the ID for identical input and persists no raw guest data", async () => {
    const payload = { name: "Synthetic Unique Guest", message: "A private test message", attendance: "attending", guestCount: 2 };
    const first = await getSubmissionId(payload);
    expect(await getSubmissionId({ ...payload })).toBe(first);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(localStorage)).not.toContain(payload.name);
    expect(JSON.stringify(localStorage)).not.toContain(payload.message);
  });
  it("uses a different ID for a different response", async () => {
    expect(await getSubmissionId({ message: "One" })).not.toBe(await getSubmissionId({ message: "Two" }));
  });
  it("recovers the persisted ID after a module reload", async () => {
    const payload = { name: "Reload", attendance: "not-attending", guestCount: 0 };
    const first = await getSubmissionId(payload);
    vi.resetModules();
    const reloaded = await import("../src/utils/submission");
    expect(await reloaded.getSubmissionId(payload)).toBe(first);
  });
  it("keeps same-page retries safe when browser storage is unavailable", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
    const payload = { name: "Storage denied" };
    expect(await getSubmissionId(payload)).toBe(await getSubmissionId(payload));
  });
});
