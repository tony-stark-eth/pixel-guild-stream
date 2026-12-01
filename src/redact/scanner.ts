const PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{8,}/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{8,}/,
  /\bgithub_pat_[A-Za-z0-9_]{8,}/,
  /\bAKIA[0-9A-Z]{12,}/,
  /\bxox[baprs]-[A-Za-z0-9-]{4,}/,
  /[0-9a-fA-F]{32,}/,
  /(?=[A-Za-z0-9+/]*\d)(?=[A-Za-z0-9+/]*[a-z])(?=[A-Za-z0-9+/]*[A-Z])[A-Za-z0-9+/]{32,}={0,2}/,
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/,
  /\b(?:\d{1,3}\.){3}\d{1,3}\b/,
  /(?:^|[^0-9A-Za-z:])(?:[0-9a-fA-F]{1,4}:){2,7}[0-9a-fA-F]{0,4}/,
  /::(?:[0-9a-fA-F]{1,4}:?)+/,
  /\/(?:home|Users)\/[^/\s]+/,
  /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,4})?\b/,
];

/** True when the text looks sensitive. Never returns or logs the text. */
export function scan(text: string, blocklist: readonly string[]): boolean {
  for (const re of PATTERNS) if (re.test(text)) return true;
  const lower = text.toLowerCase();
  for (const entry of blocklist) {
    if (entry.length > 0 && lower.includes(entry.toLowerCase())) return true;
  }
  return false;
}
