// Seeded random data for comparison tests.

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ch = (code: number) => String.fromCharCode(code);

/** Strings that are easy to get wrong when writing or reading YAML. */
export const trickyStrings: string[] = [
  "plain text",
  "",
  " ",
  "yes",
  "no",
  "on",
  "off",
  "y",
  "true",
  "False",
  "null",
  "~",
  "NULL",
  "123",
  "1.5",
  "-7",
  "0x1F",
  "0o17",
  "0777",
  "1_000",
  "1:20",
  "1e3",
  ".inf",
  "-.inf",
  ".nan",
  "2024-01-15",
  "2024-01-15T10:20:30Z",
  "2024-01-15 10:20:30",
  "<<",
  "-",
  "- item",
  "-dash",
  "?",
  "? q",
  ":",
  ":colon",
  "key: value",
  "ends with colon:",
  "a #not comment",
  "a#b",
  "#hash",
  "&anchor",
  "*alias",
  "!tag",
  "|pipe",
  ">gt",
  "'single'",
  '"double"',
  "%percent",
  "@at",
  "`tick`",
  "[bracket]",
  "{brace}",
  "a, b",
  "comma,",
  "it's",
  'say "hi"',
  "back" + ch(0x5c) + "slash",
  " leading space",
  "trailing space ",
  "tab" + ch(9) + "inside",
  ch(9) + "leading tab",
  "---",
  "...",
  "--- not a doc",
  "emoji 🚀",
  "नमस्ते",
  "Zoë",
  "line one\nline two",
  "ends with newline\n",
  "two trailing\n\n",
  "\n",
  "\nleading newline",
  "  indented first\nsecond",
  "  \nwhitespace line first",
  "middle\n\nblank",
  "line\n  indented\nback",
  "spaces at end  \nnext",
  "crlf\r\nline",
  "control" + ch(1) + "char",
  "del" + ch(0x7f),
  "nel" + ch(0x85),
  "ls" + ch(0x2028) + "ps" + ch(0x2029),
  "nbsp" + ch(0xa0),
  "bom" + ch(0xfeff),
  "lone" + ch(0xd800) + "surrogate",
  "https://example.com/a?b=c#d",
  "C:" + ch(0x5c) + "path",
  "=",
  "0",
  "-0",
  "+1",
  "1.",
  "1.2.3",
  "3d",
  "1st",
];

export function randomString(r: () => number): string {
  if (r() < 0.6) return trickyStrings[Math.floor(r() * trickyStrings.length)]!;
  const pool = "abc XYZ:#-'\"\n\t{}[],&*!|>%@`?~0123456789.é🚀";
  const chars = Array.from(pool);
  let s = "";
  const len = Math.floor(r() * 12);
  for (let i = 0; i < len; i++) s += chars[Math.floor(r() * chars.length)];
  return s;
}

export function randomKey(r: () => number): string {
  if (r() < 0.7) return ["title", "date", "tags", "a", "b", "draft", "author", "x_y", "with space", "über"][Math.floor(r() * 10)]!;
  return randomString(r);
}

export function randomScalar(r: () => number): unknown {
  const p = r();
  if (p < 0.45) return randomString(r);
  if (p < 0.55) return Math.floor(r() * 2000) - 1000;
  if (p < 0.62) return Math.round((r() - 0.5) * 1e6) / 1000;
  if (p < 0.64) return [Infinity, -Infinity, NaN, 1e21, 1.5e-7, -0, Number.MAX_SAFE_INTEGER][Math.floor(r() * 7)];
  if (p < 0.72) return r() < 0.5;
  if (p < 0.8) return null;
  return new Date(Date.UTC(1990 + Math.floor(r() * 50), Math.floor(r() * 12), 1 + Math.floor(r() * 28), Math.floor(r() * 24), Math.floor(r() * 60), Math.floor(r() * 60), r() < 0.5 ? 0 : Math.floor(r() * 1000)));
}

export function randomValue(r: () => number, depth = 0): unknown {
  const p = r();
  if (depth < 4 && p < 0.2) {
    const obj: Record<string, unknown> = {};
    const n = Math.floor(r() * 5);
    for (let i = 0; i < n; i++) obj[randomKey(r)] = randomValue(r, depth + 1);
    return obj;
  }
  if (depth < 4 && p < 0.35) {
    const n = Math.floor(r() * 5);
    return Array.from({ length: n }, () => randomValue(r, depth + 1));
  }
  return randomScalar(r);
}

export function randomData(r: () => number): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  const n = 1 + Math.floor(r() * 8);
  for (let i = 0; i < n; i++) obj[randomKey(r)] = randomValue(r, 1);
  return obj;
}
