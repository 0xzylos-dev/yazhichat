export const STAFF_APPLICATION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export function isStaffApplicationWithinRetention(
  submittedAt: string,
  now = Date.now(),
): boolean {
  const submitted = Date.parse(submittedAt);
  return (
    !Number.isFinite(submitted) ||
    now - submitted < STAFF_APPLICATION_RETENTION_MS
  );
}
