import { describe, expect, it } from "vitest";
import { scan } from "../../src/redact/scanner.ts";

describe("scan", () => {
  it.each([
    "sk-abcdef1234567890", "ghp_abcdefgh12345678", "gho_abcdefgh12345678", "github_pat_11ABCDEFG0abcdefgh",
    "AKIAABCDEFGHIJKLMNOP", "xoxb-12345-abcdef", "0123456789abcdef0123456789abcdef",
    "QWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXoxMjM0NTY3ODkw",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc123", "me@example.com", "10.0.0.12", "2001:db8::1", "fe80::1",
    "/home/alice/x", "/Users/bob", "DE89 3704 0044 0532 0130 00", "DE89370400440532013000", "see CANARY-7f3a9 here",
  ])("flags %s", (t) => {
    expect(scan(t, ["canary-7f3a9"])).toBe(true);
  });
  it.each(["src/redact/redactor.ts", "make test", "sonnet-3", "s12", "c44", "lead", "docs/some-long-directory-name/another-folder/x.md", "1.2.3"])(
    "passes %s",
    (t) => {
      expect(scan(t, ["zzz"])).toBe(false);
    },
  );
});
