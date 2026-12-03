export const PUBLIC_LOUNGE_TIME_ZONE = 'Asia/Kolkata';

const PUBLIC_LOUNGE_UTC_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function getPublicLoungeDateKey(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: PUBLIC_LOUNGE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return `${values.get('year')}-${values.get('month')}-${values.get('day')}`;
}

export function getMillisecondsUntilPublicLoungeMidnight(
  date = new Date(),
): number {
  const [year, month, day] = getPublicLoungeDateKey(date)
    .split('-')
    .map(Number);
  const nextLocalMidnightAsUtc = Date.UTC(year!, month! - 1, day! + 1);
  return (
    nextLocalMidnightAsUtc -
    PUBLIC_LOUNGE_UTC_OFFSET_MS -
    date.getTime()
  );
}
