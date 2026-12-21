// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { GuestbookProvider } from "../guestbook/GuestbookProvider";
import { WishesPanel } from "./WishesPanel";
import { IDEMPOTENCY_PROTOCOL } from "../../shared/rsvp";

const ID = "7f36c539-169a-4d52-9d35-21f04ef45af3";
vi.mock("../utils/submission", () => ({ getSubmissionId: async () => "7f36c539-169a-4d52-9d35-21f04ef45af3" }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("blocks synchronous double submission, retains failed fields and retries with the same ID", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const bodies: Array<{ submissionId: string }> = [];
  let complete: ((response: Response) => void) | undefined;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    if (init?.method !== "POST") return Response.json({ success: true, data: [] });
    bodies.push(JSON.parse(String(init.body)));
    return new Promise<Response>((resolve) => { complete = resolve; });
  });
  try {
    await act(async () => root.render(<GuestbookProvider apiUrl="/api/wishes"><WishesPanel message="RSVP" /></GuestbookProvider>));
    await act(async () => {
      const name = container.querySelector<HTMLInputElement>('[name="name"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Synthetic Guest");
      name.dispatchEvent(new Event("input", { bubbles: true }));
      const attendance = container.querySelector<HTMLSelectElement>('[name="attendance"]')!;
      attendance.value = "not-attending";
      attendance.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const submit = () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await act(async () => { submit(); submit(); });
    expect(bodies).toHaveLength(1);
    expect(container.querySelector<HTMLButtonElement>(".wish-submit")!.disabled).toBe(true);
    await act(async () => { complete!(Response.json({ success: true, rsvpSaved: true })); });
    expect(container.querySelector(".is-success")).toBeNull();
    expect(container.querySelector(".is-error")).not.toBeNull();
    expect(container.querySelector<HTMLInputElement>('[name="name"]')!.value).toBe("Synthetic Guest");
    await act(async () => { submit(); });
    expect(bodies.map(body => body.submissionId)).toEqual([ID, ID]);
    await act(async () => { complete!(Response.json({ success: true, rsvpSaved: true, submissionId: ID, protocol: IDEMPOTENCY_PROTOCOL })); });
    expect(container.querySelector(".is-success")?.textContent).toContain("RSVP berjaya disimpan");
    expect(container.querySelector(".is-success")?.textContent).not.toContain("Ucapan anda dipaparkan");
  } finally {
    await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks();
  }
});
