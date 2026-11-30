// A TOML parser and writer for front matter (Hugo uses TOML between +++ lines).
// It supports key/value pairs, bare, quoted and dotted keys, [tables],
// [[arrays of tables]], all four string kinds, integers, floats, booleans,
// offset and local dates and date-times, local times, arrays and inline tables.
// Anything else is an error with a line and column.

import { MdmatterError } from "./errors.js";
import { setKey, hasOwn, isPlainObject } from "./objects.js";

export interface TomlParseOptions {
  /** Added to line numbers in errors, for a block that starts later in a file. */
  lineOffset?: number;
}

type Table = Record<string, unknown>;

const MAX_DEPTH = 100;
const BACKSLASH = String.fromCharCode(0x5c);

class TomlParser {
  src: string;
  pos = 0;
  lineOffset: number;
  depth = 0;
  root: Table = {};
  /** Tables created by a [header] or as a parent of one, and how. */
  defined = new WeakSet<object>(); // created by a [header] or [[header]] entry
  implicit = new WeakSet<object>(); // created as a parent of a header
  dotted = new WeakSet<object>(); // created by a dotted key in key/value pairs
  frozen = new WeakSet<object>(); // inline tables and static arrays: never extended
  tableArrays = new WeakSet<object>(); // arrays made by [[header]]

  constructor(src: string, lineOffset: number) {
    this.src = src;
    this.lineOffset = lineOffset;
  }

  fail(message: string, at = this.pos): never {
    const before = this.src.slice(0, at);
    const line = before.split("\n").length;
    const column = at - before.lastIndexOf("\n");
    throw new MdmatterError(message, { line: line + this.lineOffset, column });
  }

  peek(offset = 0): string {
    return this.src[this.pos + offset] ?? "";
  }

  skipSpaces(): void {
    while (this.peek() === " " || this.peek() === "\t") this.pos++;
  }

  skipComment(): void {
    if (this.peek() === "#") {
      while (this.pos < this.src.length && this.peek() !== "\n") {
        const c = this.src.charCodeAt(this.pos);
        if ((c < 0x20 && c !== 0x09 && c !== 0x0d) || c === 0x7f) this.fail("control characters are not allowed in comments");
        this.pos++;
      }
    }
  }

  /** Skips spaces, comments and line breaks. */
  skipBlank(): void {
    for (;;) {
      this.skipSpaces();
      this.skipComment();
      if (this.peek() === "\n") this.pos++;
      else if (this.peek() === "\r" && this.peek(1) === "\n") this.pos += 2;
      else return;
    }
  }

  expectLineEnd(): void {
    this.skipSpaces();
    this.skipComment();
    if (this.pos >= this.src.length) return;
    if (this.peek() === "\n") {
      this.pos++;
      return;
    }
    if (this.peek() === "\r" && this.peek(1) === "\n") {
      this.pos += 2;
      return;
    }
    this.fail(`unexpected "${this.peek()}"; expected the end of the line`);
  }

  parse(): Table {
    let current = this.root;
    for (;;) {
      this.skipBlank();
      if (this.pos >= this.src.length) return this.root;
      if (this.peek() === "[") {
        current = this.peek(1) === "[" ? this.readArrayTableHeader() : this.readTableHeader();
      } else {
        this.readKeyValue(current);
      }
      this.expectLineEnd();
    }
  }

  readKey(): string[] {
    const parts: string[] = [];
    for (;;) {
      this.skipSpaces();
      const c = this.peek();
      if (c === '"') {
        if (this.src.startsWith('"""', this.pos)) this.fail("a key can't be a multi-line string");
        parts.push(this.readBasicString());
      } else if (c === "'") {
        if (this.src.startsWith("'''", this.pos)) this.fail("a key can't be a multi-line string");
        parts.push(this.readLiteralString());
      } else {
        const start = this.pos;
        while (/[A-Za-z0-9_-]/.test(this.peek())) this.pos++;
        if (this.pos === start) this.fail(c === "" || c === "\n" || c === "\r" ? "a key is expected" : `unexpected "${c}" in a key`);
        parts.push(this.src.slice(start, this.pos));
      }
      this.skipSpaces();
      if (this.peek() !== ".") return parts;
      this.pos++;
    }
  }

  readTableHeader(): Table {
    const at = this.pos;
    this.pos++;
    const key = this.readKey();
    if (this.peek() !== "]") this.fail('"]" is expected at the end of a table header');
    this.pos++;
    const parent = this.walk(this.root, key.slice(0, -1), at, true);
    const last = key[key.length - 1]!;
    if (hasOwn(parent, last)) {
      const existing = parent[last];
      if (!isPlainObject(existing) || this.defined.has(existing) || this.frozen.has(existing) || this.dotted.has(existing)) {
        this.fail(`table [${key.join(".")}] is defined more than once`, at);
      }
      if (!this.implicit.has(existing)) this.fail(`table [${key.join(".")}] is defined more than once`, at);
      this.implicit.delete(existing);
      this.defined.add(existing);
      return existing;
    }
    const table: Table = {};
    this.defined.add(table);
    setKey(parent, last, table);
    return table;
  }

  readArrayTableHeader(): Table {
    const at = this.pos;
    this.pos += 2;
    const key = this.readKey();
    if (this.peek() !== "]" || this.peek(1) !== "]") this.fail('"]]" is expected at the end of an array of tables header');
    this.pos += 2;
    const parent = this.walk(this.root, key.slice(0, -1), at, true);
    const last = key[key.length - 1]!;
    let array: unknown[];
    if (hasOwn(parent, last)) {
      const existing = parent[last];
      if (!Array.isArray(existing) || !this.tableArrays.has(existing)) {
        this.fail(`[[${key.join(".")}]] conflicts with a value defined earlier`, at);
      }
      array = existing;
    } else {
      array = [];
      this.tableArrays.add(array);
      setKey(parent, last, array);
    }
    const table: Table = {};
    this.defined.add(table);
    array.push(table);
    return table;
  }

  /** Follows (and creates) the tables named by `path`, for headers or dotted keys. */
  walk(start: Table, path: string[], at: number, forHeader: boolean): Table {
    let table = start;
    for (const part of path) {
      if (hasOwn(table, part)) {
        let next = table[part];
        if (Array.isArray(next) && this.tableArrays.has(next) && forHeader) {
          next = next[next.length - 1];
        }
        if (!isPlainObject(next) || this.frozen.has(next)) this.fail(`"${part}" is already a value, not a table`, at);
        if (!forHeader && (this.defined.has(next) || this.implicit.has(next)) && !this.dotted.has(next)) {
          this.fail(`can't add keys to table "${part}" with a dotted key here`, at);
        }
        table = next;
      } else {
        const created: Table = {};
        if (forHeader) this.implicit.add(created);
        else this.dotted.add(created);
        setKey(table, part, created);
        table = created;
      }
    }
    return table;
  }

  readKeyValue(table: Table): void {
    const at = this.pos;
    const key = this.readKey();
    if (this.peek() !== "=") this.fail('"=" is expected after a key');
    this.pos++;
    this.skipSpaces();
    const value = this.readValue();
    const target = this.walk(table, key.slice(0, -1), at, false);
    const last = key[key.length - 1]!;
    if (hasOwn(target, last)) this.fail(`duplicate key "${key.join(".")}"`, at);
    setKey(target, last, value);
  }

  readValue(): unknown {
    const c = this.peek();
    if (c === '"') return this.src.startsWith('"""', this.pos) ? this.readMultilineBasic() : this.readBasicString();
    if (c === "'") return this.src.startsWith("'''", this.pos) ? this.readMultilineLiteral() : this.readLiteralString();
    if (c === "[") return this.readArray();
    if (c === "{") return this.readInlineTable();
    if (this.src.startsWith("true", this.pos) && !/[A-Za-z0-9_-]/.test(this.peek(4))) {
      this.pos += 4;
      return true;
    }
    if (this.src.startsWith("false", this.pos) && !/[A-Za-z0-9_-]/.test(this.peek(5))) {
      this.pos += 5;
      return false;
    }
    return this.readNumberOrDate();
  }

  readEscape(): string {
    // At the character after the backslash.
    const c = this.peek();
    this.pos++;
    switch (c) {
      case "b":
        return String.fromCharCode(0x08);
      case "t":
        return String.fromCharCode(0x09);
      case "n":
        return String.fromCharCode(0x0a);
      case "f":
        return String.fromCharCode(0x0c);
      case "r":
        return String.fromCharCode(0x0d);
      case "e":
        return String.fromCharCode(0x1b);
      case '"':
        return '"';
      case BACKSLASH:
        return BACKSLASH;
      case "u":
      case "U":
      case "x": {
        const len = c === "u" ? 4 : c === "U" ? 8 : 2;
        const hex = this.src.slice(this.pos, this.pos + len);
        if (!new RegExp(`^[0-9A-Fa-f]{${len}}$`).test(hex)) this.fail("invalid unicode escape", this.pos - 2);
        const code = parseInt(hex, 16);
        if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) this.fail("invalid unicode escape", this.pos - 2);
        this.pos += len;
        return String.fromCodePoint(code);
      }
    }
    return this.fail("unknown escape sequence", this.pos - 2);
  }

  checkChar(code: number, multiline: boolean): void {
    if ((code < 0x20 && code !== 0x09 && !(multiline && (code === 0x0a || code === 0x0d))) || code === 0x7f) {
      this.fail("control characters must be escaped in strings");
    }
  }

  readBasicString(): string {
    this.pos++;
    let out = "";
    for (;;) {
      if (this.pos >= this.src.length) this.fail("unterminated string");
      const c = this.peek();
      if (c === '"') {
        this.pos++;
        return out;
      }
      if (c === "\n" || c === "\r") this.fail("unterminated string");
      if (c === BACKSLASH) {
        this.pos++;
        out += this.readEscape();
        continue;
      }
      this.checkChar(this.src.charCodeAt(this.pos), false);
      out += c;
      this.pos++;
    }
  }

  readLiteralString(): string {
    this.pos++;
    const start = this.pos;
    for (;;) {
      if (this.pos >= this.src.length) this.fail("unterminated string");
      const c = this.peek();
      if (c === "'") break;
      if (c === "\n" || c === "\r") this.fail("unterminated string");
      this.checkChar(this.src.charCodeAt(this.pos), false);
      this.pos++;
    }
    const out = this.src.slice(start, this.pos);
    this.pos++;
    return out;
  }

  skipFirstNewline(): void {
    if (this.peek() === "\n") this.pos++;
    else if (this.peek() === "\r" && this.peek(1) === "\n") this.pos += 2;
  }

  readMultilineBasic(): string {
    this.pos += 3;
    this.skipFirstNewline();
    let out = "";
    for (;;) {
      if (this.pos >= this.src.length) this.fail("unterminated multi-line string");
      if (this.src.startsWith('"""', this.pos)) {
        // Up to two quotes may sit right before the closing delimiter.
        let extra = 0;
        while (extra < 2 && this.peek(3 + extra) === '"') extra++;
        out += '"'.repeat(extra);
        this.pos += 3 + extra;
        return out;
      }
      const c = this.peek();
      if (c === BACKSLASH) {
        // A backslash at the end of a line trims the line break and following whitespace.
        let p = this.pos + 1;
        while (this.src[p] === " " || this.src[p] === "\t") p++;
        if (this.src[p] === "\n" || (this.src[p] === "\r" && this.src[p + 1] === "\n")) {
          this.pos = p;
          while (/[ \t\r\n]/.test(this.peek()) && this.pos < this.src.length) this.pos++;
          continue;
        }
        this.pos++;
        out += this.readEscape();
        continue;
      }
      if (c === "\r" && this.peek(1) === "\n") {
        out += "\n";
        this.pos += 2;
        continue;
      }
      this.checkChar(this.src.charCodeAt(this.pos), true);
      out += c;
      this.pos++;
    }
  }

  readMultilineLiteral(): string {
    this.pos += 3;
    this.skipFirstNewline();
    let out = "";
    for (;;) {
      if (this.pos >= this.src.length) this.fail("unterminated multi-line string");
      if (this.src.startsWith("'''", this.pos)) {
        let extra = 0;
        while (extra < 2 && this.peek(3 + extra) === "'") extra++;
        out += "'".repeat(extra);
        this.pos += 3 + extra;
        return out;
      }
      const c = this.peek();
      if (c === "\r" && this.peek(1) === "\n") {
        out += "\n";
        this.pos += 2;
        continue;
      }
      this.checkChar(this.src.charCodeAt(this.pos), true);
      out += c;
      this.pos++;
    }
  }

  enter(): void {
    if (++this.depth > MAX_DEPTH) this.fail(`nesting is deeper than ${MAX_DEPTH} levels`);
  }

  readArray(): unknown[] {
    this.enter();
    this.pos++;
    const out: unknown[] = [];
    for (;;) {
      this.skipBlank();
      if (this.peek() === "]") {
        this.pos++;
        break;
      }
      if (this.pos >= this.src.length) this.fail("unterminated array");
      out.push(this.readValue());
      this.skipBlank();
      if (this.peek() === ",") {
        this.pos++;
        continue;
      }
      if (this.peek() === "]") {
        this.pos++;
        break;
      }
      this.fail('"," or "]" is expected in an array');
    }
    this.frozen.add(out);
    this.depth--;
    return out;
  }

  readInlineTable(): Table {
    this.enter();
    this.pos++;
    const table: Table = {};
    this.skipBlank();
    if (this.peek() === "}") {
      this.pos++;
    } else {
      for (;;) {
        this.skipBlank();
        this.readKeyValue(table);
        this.skipBlank();
        if (this.peek() === ",") {
          this.pos++;
          continue;
        }
        if (this.peek() === "}") {
          this.pos++;
          break;
        }
        this.fail('"," or "}" is expected in an inline table');
      }
    }
    this.freeze(table);
    this.depth--;
    return table;
  }

  freeze(table: Table): void {
    this.frozen.add(table);
    for (const value of Object.values(table)) if (isPlainObject(value) && this.dotted.has(value)) this.freeze(value);
  }

  readNumberOrDate(): unknown {
    const start = this.pos;
    // Dates and times may contain one space between the date and the time.
    const m = /^[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt ][0-9]{2}:[0-9]{2}/.exec(this.src.slice(start, start + 16));
    let end = start;
    const token = (from: number) => {
      let p = from;
      while (p < this.src.length && /[0-9A-Za-z_:.+-]/.test(this.src[p]!)) p++;
      return p;
    };
    if (m) {
      end = token(start + 11);
    } else {
      end = token(start);
    }
    const text = this.src.slice(start, end);
    if (text === "") this.fail(this.pos >= this.src.length || this.peek() === "\n" ? "a value is expected" : `unexpected "${this.peek()}"; a value is expected`);
    const value = parseScalar(text.replace(/^([0-9]{4}-[0-9]{2}-[0-9]{2}) /, "$1T"));
    if (value === undefined) this.fail(`invalid value "${text}"`, start);
    this.pos = end;
    return value;
  }
}

const DEC_INT = /^[+-]?(?:0|[1-9](?:_?[0-9])*)$/;
const HEX_INT = /^0x[0-9A-Fa-f](?:_?[0-9A-Fa-f])*$/;
const OCT_INT = /^0o[0-7](?:_?[0-7])*$/;
const BIN_INT = /^0b[01](?:_?[01])*$/;
const FLOAT = /^[+-]?(?:0|[1-9](?:_?[0-9])*)(?:\.[0-9](?:_?[0-9])*)?(?:[eE][+-]?[0-9](?:_?[0-9])*)?$/;
const DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const DATE_TIME =
  /^([0-9]{4})-([0-9]{2})-([0-9]{2})[Tt]([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?([Zz]|[+-][0-9]{2}:[0-9]{2})?$/;
const TIME = /^([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?$/;

function validDate(y: number, mo: number, d: number): boolean {
  if (mo < 1 || mo > 12 || d < 1) return false;
  const days = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= days[mo - 1]!;
}

function validTime(h: number, mi: number, s: number): boolean {
  return h <= 23 && mi <= 59 && s <= 60;
}

function parseScalar(text: string): unknown {
  if (DEC_INT.test(text)) return Number(text.replace(/_/g, ""));
  if (HEX_INT.test(text)) return parseInt(text.slice(2).replace(/_/g, ""), 16);
  if (OCT_INT.test(text)) return parseInt(text.slice(2).replace(/_/g, ""), 8);
  if (BIN_INT.test(text)) return parseInt(text.slice(2).replace(/_/g, ""), 2);
  if (/^[+-]?inf$/.test(text)) return text[0] === "-" ? -Infinity : Infinity;
  if (/^[+-]?nan$/.test(text)) return NaN;
  if (FLOAT.test(text)) return Number(text.replace(/_/g, ""));
  let m = DATE.exec(text);
  if (m) {
    if (!validDate(+m[1]!, +m[2]!, +m[3]!)) return undefined;
    return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  }
  m = DATE_TIME.exec(text);
  if (m) {
    const [, y, mo, d, h, mi, s = "0", frac = "", zone] = m;
    if (!validDate(+y!, +mo!, +d!) || !validTime(+h!, +mi!, +s)) return undefined;
    const ms = +frac.slice(0, 3).padEnd(3, "0");
    let time = Date.UTC(+y!, +mo! - 1, +d!, +h!, +mi!, +s, ms);
    if (zone && zone !== "Z" && zone !== "z") {
      const sign = zone[0] === "-" ? -1 : 1;
      time -= sign * (+zone.slice(1, 3) * 60 + +zone.slice(4, 6)) * 60000;
    }
    return new Date(time);
  }
  m = TIME.exec(text);
  if (m) {
    if (!validTime(+m[1]!, +m[2]!, +(m[3] ?? 0))) return undefined;
    // A local time has no date, so it stays text, such as "07:32:00".
    return text;
  }
  return undefined;
}

/**
 * Parses TOML into a plain object. Dates become Date objects (local dates and
 * date-times are read as UTC), and local times stay strings.
 * Throws MdmatterError with a line and column for invalid TOML.
 */
export function parseToml(source: string, options: TomlParseOptions = {}): Record<string, unknown> {
  let src = String(source);
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);
  return new TomlParser(src, options.lineOffset ?? 0).parse();
}

// ---------------------------------------------------------------------------
// Writer

function tomlString(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22) out += BACKSLASH + '"';
    else if (c === 0x5c) out += BACKSLASH + BACKSLASH;
    else if (c === 0x0a) out += BACKSLASH + "n";
    else if (c === 0x09) out += BACKSLASH + "t";
    else if (c === 0x0d) out += BACKSLASH + "r";
    else if (c < 0x20 || c === 0x7f) out += BACKSLASH + "u" + c.toString(16).toUpperCase().padStart(4, "0");
    else out += s[i];
  }
  return out + '"';
}

function tomlKey(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : tomlString(key);
}

function tomlNumber(n: number): string {
  if (Number.isNaN(n)) return "nan";
  if (n === Infinity) return "inf";
  if (n === -Infinity) return "-inf";
  if (Number.isInteger(n) && Math.abs(n) < 1e21) return String(n);
  const s = String(n);
  // TOML floats need digits on both sides of the dot, and a dot or exponent.
  return s.includes(".") || s.includes("e") ? s.replace(/e\+?/, "e") : s + ".0";
}

function isTable(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
}

function isTableArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.length > 0 && value.every(isTable);
}

function inlineValue(value: unknown, seen: Set<object>): string {
  if (value === null || value === undefined) {
    throw new MdmatterError("TOML has no null value; remove the key or use another value");
  }
  if (typeof value === "string") return tomlString(value);
  if (typeof value === "number") return tomlNumber(value);
  if (typeof value === "bigint") return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new MdmatterError("cannot write an invalid Date to TOML");
    return value.toISOString();
  }
  if (typeof value === "object") {
    if (seen.has(value)) throw new MdmatterError("cannot stringify data that contains itself (a circular reference)");
    seen.add(value);
    let out: string;
    if (Array.isArray(value)) {
      out = "[" + value.map((v) => inlineValue(v, seen)).join(", ") + "]";
    } else {
      const entries = Object.entries(value).filter(([, v]) => v !== undefined && typeof v !== "function");
      out = entries.length === 0 ? "{}" : "{ " + entries.map(([k, v]) => `${tomlKey(k)} = ${inlineValue(v, seen)}`).join(", ") + " }";
    }
    seen.delete(value);
    return out;
  }
  throw new MdmatterError(`cannot write a ${typeof value} to TOML`);
}

function writeTable(table: Record<string, unknown>, path: string[], out: string[], seen: Set<object>, header: string | null): void {
  if (seen.has(table)) throw new MdmatterError("cannot stringify data that contains itself (a circular reference)");
  seen.add(table);
  const entries = Object.entries(table).filter(([, v]) => v !== undefined && typeof v !== "function");
  const simple = entries.filter(([, v]) => !isTable(v) && !isTableArray(v));
  const nested = entries.filter(([, v]) => isTable(v) || isTableArray(v));

  if (header !== null && (simple.length > 0 || nested.length === 0)) {
    if (out.length > 0) out.push("");
    out.push(header);
  } else if (header !== null && header.startsWith("[[")) {
    if (out.length > 0) out.push("");
    out.push(header);
  }
  for (const [k, v] of simple) out.push(`${tomlKey(k)} = ${inlineValue(v, seen)}`);
  for (const [k, v] of nested) {
    const childPath = [...path, tomlKey(k)];
    if (Array.isArray(v)) {
      for (const item of v) writeTable(item as Record<string, unknown>, childPath, out, seen, `[[${childPath.join(".")}]]`);
    } else {
      writeTable(v as Record<string, unknown>, childPath, out, seen, `[${childPath.join(".")}]`);
    }
  }
  seen.delete(table);
}

/**
 * Writes a plain object as TOML: simple values first, then [tables] and
 * [[arrays of tables]]. Dates are written as UTC offset date-times.
 * Throws MdmatterError for null values, which TOML can't hold.
 */
export function stringifyToml(data: Record<string, unknown>): string {
  if (!isTable(data)) throw new MdmatterError("TOML front matter must be an object");
  const out: string[] = [];
  writeTable(data, [], out, new Set(), null);
  return out.length === 0 ? "" : out.join("\n") + "\n";
}
