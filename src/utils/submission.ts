import { isSubmissionId } from "../../shared/rsvp";

const STORAGE_PREFIX = "wedding-rsvp-v1:";
const RECEIPT_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;
const memoryReceipts = new Map<string, { id: string; expiresAt: number }>();

export async function getSubmissionId(payload: object) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const key = STORAGE_PREFIX + fingerprint;
  const findOrCreate = () => {
    let receipt = memoryReceipts.get(key);
    try {
      const stored = JSON.parse(localStorage.getItem(key) || "null");
      if (stored && isSubmissionId(stored.id) && stored.expiresAt > Date.now()) receipt = stored;
      // Persist only opaque IDs/fingerprints, never names, messages or attendance.
      for (const storageKey of Object.keys(localStorage)) {
        if (!storageKey.startsWith(STORAGE_PREFIX)) continue;
        const value = JSON.parse(localStorage.getItem(storageKey) || "null");
        if (!value || value.expiresAt < Date.now()) localStorage.removeItem(storageKey);
      }
    } catch { /* Private browsing may deny persistent storage. */ }
    if (!receipt || receipt.expiresAt <= Date.now()) {
      receipt = { id: crypto.randomUUID(), expiresAt: Date.now() + RECEIPT_LIFETIME_MS };
    }
    memoryReceipts.set(key, receipt);
    try { localStorage.setItem(key, JSON.stringify(receipt)); } catch { /* Same-page retries still reuse memory. */ }
    return receipt.id;
  };
  return navigator.locks ? navigator.locks.request(key, findOrCreate) : findOrCreate();
}
