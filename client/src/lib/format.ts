const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Formats an ISO date string into a locale-aware medium date and short time.
 */
export function formatDateTime(iso: string): string {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return iso;
  }
  return dateTimeFormatter.format(timestamp);
}

/**
 * Formats an ISO date string into a locale-aware short time (HH:MM).
 */
export function formatTime(iso: string): string {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return iso;
  }
  return timeFormatter.format(timestamp);
}
