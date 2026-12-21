export type Attendance = "attending" | "not-attending";

export interface Rsvp {
  attendance: Attendance;
  guestCount: number;
}

export const MAX_GUEST_COUNT = 3;
export const IDEMPOTENCY_PROTOCOL = "timestamp-note-v1";
export const SUBMISSION_TIMEOUT_MS = 35_000;

export function isSubmissionId(value: unknown): value is string {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function isValidRsvp(value: unknown): value is Rsvp {
  if (!value || typeof value !== "object") return false;
  const rsvp = value as Record<string, unknown>;
  if (rsvp.attendance === "not-attending") return rsvp.guestCount === 0;
  return rsvp.attendance === "attending"
    && typeof rsvp.guestCount === "number"
    && Number.isInteger(rsvp.guestCount)
    && rsvp.guestCount >= 1
    && rsvp.guestCount <= MAX_GUEST_COUNT;
}
