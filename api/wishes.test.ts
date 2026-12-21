import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEMPOTENCY_PROTOCOL } from "../shared/rsvp";

const ID = "7f36c539-169a-4d52-9d35-21f04ef45af3";
const ack = { submissionId: ID, protocol: IDEMPOTENCY_PROTOCOL };
const capabilities = () => Response.json({ success: true, capabilities: { rsvp: true, idempotency: IDEMPOTENCY_PROTOCOL } });
async function request(body: Record<string, unknown>) {
  const { default: handler } = await import("./wishes");
  return handler.fetch(new Request("https://example.test/api/wishes", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ submissionId: ID, ...body }),
  }));
}

describe("combined RSVP API", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("WISHES_STORAGE_MODE", "google");
    vi.stubEnv("GOOGLE_WISHES_SCRIPT_URL", "https://script.google.com/macros/s/test/exec");
    vi.stubEnv("GOOGLE_WISHES_WRITE_SECRET", "test-only-secret");
    vi.stubEnv("WISHES_ADAPTER_PROTOCOL", IDEMPOTENCY_PROTOCOL);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  it.each([
    { attendance: "maybe", guestCount: 1 }, { attendance: "attending", guestCount: 0 },
    { attendance: "attending", guestCount: 4 }, { attendance: "attending", guestCount: 6 },
    { attendance: "attending", guestCount: 1.5 }, { attendance: "attending", guestCount: "2" },
    { attendance: "not-attending", guestCount: 2 },
  ])("rejects invalid attendance/count before contacting storage: %j", async rsvp => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect((await request({ name: "Guest", message: "Best wishes", ...rsvp })).status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does not write when the adapter lacks idempotency", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ success: true, capabilities: { rsvp: true } }));
    expect((await request({ name: "Guest", attendance: "attending", guestCount: 2 })).status).toBe(503);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("saves RSVP and wish together and strips private fields", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(capabilities()).mockResolvedValueOnce(Response.json({
      success: true, rsvpSaved: true, ...ack,
      data: { id: "wish-2", name: "Guest", message: "Best wishes", createdAt: "2026-10-18", attendance: "attending", guestCount: 2 },
    }));
    const response = await request({ name: "Guest", message: "Best wishes", attendance: "attending", guestCount: 2 });
    const result = await response.json();
    expect(response.status).toBe(201);
    expect(result.rsvpSaved).toBe(true);
    expect(result.data).not.toHaveProperty("attendance");
    expect(result.data).not.toHaveProperty("guestCount");
    expect(JSON.parse(String(fetchSpy.mock.calls[1][1]?.body))).toMatchObject({ submissionId: ID, attendance: "attending", guestCount: 2 });
  });

  it("accepts a decline without publishing an empty wish", async () => {
    vi.stubEnv("WISHES_STORAGE_MODE", "mock");
    expect(await (await request({ name: "Guest", attendance: "not-attending", guestCount: 0 })).json()).toEqual({ success: true, rsvpSaved: true, ...ack });
    const { default: handler } = await import("./wishes");
    expect(JSON.stringify(await (await handler.fetch(new Request("https://example.test/api/wishes"))).json())).not.toContain('"name":"Guest"');
  });

  it("never confirms without the correct receipt and saved acknowledgement", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(capabilities()).mockResolvedValueOnce(Response.json({ success: true, ...ack }));
    expect((await request({ name: "Guest", attendance: "not-attending", guestCount: 0 })).status).toBe(502);
  });

  it("fails closed when the deployment protocol gate is not enabled", async () => {
    vi.stubEnv("WISHES_ADAPTER_PROTOCOL", "");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect((await request({ name: "Guest", attendance: "attending", guestCount: 1 })).status).toBe(503);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("cannot acknowledge an in-memory RSVP on a production deployment", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("WISHES_STORAGE_MODE", "mock");
    vi.stubEnv("WISHES_ADAPTER_PROTOCOL", "");
    expect((await request({ name: "Guest", attendance: "attending", guestCount: 1 })).status).toBe(503);
  });

  it("rejects oversized streamed bodies and honeypots before Google", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect((await request({ name: "x".repeat(5000), message: "Hello" })).status).toBe(413);
    expect((await request({ name: "Guest", message: "Hello", website: "spam.example" })).status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("requires a UUID before contacting Google", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect((await request({ name: "Guest", message: "Hello", submissionId: "bad" })).status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("deduplicates parallel mock requests and rejects changed payloads", async () => {
    vi.stubEnv("WISHES_STORAGE_MODE", "mock");
    const payload = { name: "Guest", message: "Hello", attendance: "attending", guestCount: 2 };
    const [first, second] = await Promise.all([request(payload), request(payload)]);
    expect(await first.json()).toEqual(await second.json());
    const { default: handler } = await import("./wishes");
    const list = await (await handler.fetch(new Request("https://example.test/api/wishes"))).json();
    expect(list.data.filter((wish: { message: string }) => wish.message === "Hello")).toHaveLength(1);
    expect((await request({ ...payload, guestCount: 3 })).status).toBe(409);
  });

  it("coalesces fifty simultaneous public reads", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ success: true, data: [] }));
    const { default: handler } = await import("./wishes");
    const responses = await Promise.all(Array.from({ length: 50 }, () => handler.fetch(new Request("https://example.test/api/wishes"))));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(responses.every(response => response.status === 200)).toBe(true);
    expect(responses[0].headers.get("Cache-Control")).toContain("max-age=15");
    expect(responses[0].headers.get("Vercel-CDN-Cache-Control")).toContain("s-maxage=30");
  });

  it("does not cache failures", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(Response.json({ success: true, data: [] }));
    const { default: handler } = await import("./wishes");
    expect((await handler.fetch(new Request("https://example.test/api/wishes"))).status).toBe(502);
    expect((await handler.fetch(new Request("https://example.test/api/wishes"))).status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("reuses the lightweight capability check and translates contention to retryable 429", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(capabilities()).mockImplementation(async () => Response.json({ success: false, errorCode: "busy" }));
    const payload = { name: "Guest", attendance: "attending", guestCount: 2 };
    const first = await request(payload);
    expect(first.status).toBe(429);
    expect(first.headers.get("Retry-After")).toBe("10");
    expect((await request(payload)).status).toBe(429);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(String(fetchSpy.mock.calls[0][0])).toContain("capabilities=1");
    expect(first.headers.get("Cache-Control")).toBe("no-store");
  });

  it("does not accept a receipt for a different submission", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(capabilities()).mockResolvedValueOnce(Response.json({ success: true, rsvpSaved: true, protocol: IDEMPOTENCY_PROTOCOL, submissionId: crypto.randomUUID() }));
    expect((await request({ name: "Guest", attendance: "not-attending", guestCount: 0 })).status).toBe(502);
  });
});
