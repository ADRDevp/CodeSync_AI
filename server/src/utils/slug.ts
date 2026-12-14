import crypto from 'node:crypto';

const SLUG_ALPHABET = 'abcdefghijkmnopqrstuvwxyz23456789';

function randomSegment(length: number): string {
  const bytes = crypto.randomBytes(length);
  let result = '';

  for (const byte of bytes) {
    result += SLUG_ALPHABET.charAt(byte % SLUG_ALPHABET.length);
  }

  return result;
}

export function generateRoomSlug(): string {
  return `${randomSegment(4)}-${randomSegment(4)}`;
}
