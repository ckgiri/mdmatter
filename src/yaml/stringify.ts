// A small YAML writer for front matter. It writes block mappings and sequences,
// quotes strings only when they would otherwise read back differently, writes
// dates as ISO 8601 and multi-line strings as literal block scalars.
// Its output always parses back (with mdmatter or js-yaml) to the same data.

import { MdmatterError } from "../errors.js";
import { isAmbiguousPlain } from "./parse.js";

const BACKSLASH = String.fromCharCode(0x5c);

/** Characters that can't start a plain scalar, or make a reader see something else. */
const INDICATORS = new Set(["-", "?", ":", ",", "[", "]", "{", "}", "#", "&", "*", "!", "|", ">", "'", '"', "%", "@", "`"]);

/** True for characters that must be escaped inside a double-quoted scalar. */
function needsEscape(code: number, next: number, prev: number): boolean {
  if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  if (code === 0x2028 || code === 0x2029 || code === 0xfeff || code === 0xfffe || code === 0xffff) return true;
  if (code >= 0xd800 && code <= 0xdbff) return !(next >= 0xdc00 && next <= 0xdfff);
  if (code >= 0xdc00 && code <= 0xdfff) return !(prev >= 0xd800 && prev <= 0xdbff);
  return false;
}

function hasSpecialChars(s: string, allowTab: boolean): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x09 && allowTab) continue;
    if (needsEscape(c, s.charCodeAt(i + 1), s.charCodeAt(i - 1))) return true;
  }
  return false;
}

function hex(code: number, width: number): string {
  return code.toString(16).toUpperCase().padStart(width, "0");
}

function doubleQuote(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22) out += BACKSLASH + '"';
    else if (c === 0x5c) out += BACKSLASH + BACKSLASH;
    else if (c === 0x0a) out += BACKSLASH + "n";
    else if (c === 0x09) out += BACKSLASH + "t";
    else if (c === 0x0d) out += BACKSLASH + "r";
    else if (c === 0x00) out += BACKSLASH + "0";
    else if (needsEscape(c, s.charCodeAt(i + 1), s.charCodeAt(i - 1))) {
      out += c <= 0xff ? BACKSLASH + "x" + hex(c, 2) : BACKSLASH + "u" + hex(c, 4);
    } else out += s[i];
  }
  return out + '"';
}

function singleQuote(s: string): string {
  return "'" + s.replace(/'/g, "''") + "'";
}

/**
 * Strings that older YAML 1.1 readers (such as gray-matter's js-yaml 3) read as
 * numbers: "1_000", "1:20", "0777". Quoting them keeps the output portable.
 */
const NUMBER_LIKE = /^[-+]?[.0-9][0-9a-fA-FxXoObB_.:eE+-]*$/;
/** Words that YAML 1.1 readers (such as Ruby's, used by Jekyll) read as booleans. */
const YAML11_BOOL = /^(?:y|Y|yes|Yes|YES|n|N|no|No|NO|on|On|ON|off|Off|OFF)$/;

/** True when the string can be written without quotes and read back unchanged. */
function canBePlain(s: string): boolean {
  if (s === "" || isAmbiguousPlain(s) || NUMBER_LIKE.test(s) || YAML11_BOOL.test(s)) return false;
  const first = s[0]!;
  const last = s[s.length - 1]!;
  if (INDICATORS.has(first) || first === " " || first === "\t") return false;
  if (last === " " || last === "\t" || last === ":") return false;
  if (s.startsWith("---") || s.startsWith("...")) return false;
  if (s.includes(": ") || s.includes(":\t") || s.includes(" #") || s.includes("\t#")) return false;
  if (hasSpecialChars(s, true)) return false;
  return true;
}

/** A string on one line: plain if possible, else single quotes, else double quotes. */
function inlineString(s: string): string {
  if (canBePlain(s)) return s;
  if (!hasSpecialChars(s, false)) return singleQuote(s);
  return doubleQuote(s);
}

/** Lines for a literal block scalar, or undefined when the string doesn't suit one. */
function blockString(s: string, indent: number): string | undefined {
  if (!s.includes("\n") || s.includes("\r")) return undefined;
  if (hasSpecialChars(s.replace(/\n/g, ""), true)) return undefined;
  // Several trailing line breaks would need "keep" chomping, which doesn't survive
  // the line break that belongs to the closing delimiter. Quote those instead.
  if (s.endsWith("\n\n") || s === "\n") return undefined;

  const chomp = s.endsWith("\n") ? "" : "-";
  const body = s.endsWith("\n") ? s.slice(0, -1) : s;
  const lines = body.split("\n");
  const firstText = lines.find((line) => line !== "");
  if (firstText === undefined) return undefined;
  const indicator = firstText.startsWith(" ") ? "2" : "";
  const pad = " ".repeat(indent);
  return "|" + indicator + chomp + "\n" + lines.map((line) => (line === "" ? "" : pad + line)).join("\n");
}

function formatKey(key: string): string {
  return inlineString(key);
}

function encodeBase64(bytes: Uint8Array): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += chars[a >> 2];
    out += chars[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? "=" : chars[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? "=" : chars[c & 63];
  }
  return out;
}

function formatNumber(n: number): string {
  if (Number.isNaN(n)) return ".nan";
  if (n === Infinity) return ".inf";
  if (n === -Infinity) return "-.inf";
  if (Object.is(n, -0)) return "-0.0";
  return String(n);
}

type Prepared =
  | { kind: "scalar"; text: string }
  | { kind: "map"; entries: Array<[string, unknown]> }
  | { kind: "seq"; items: unknown[] };

class Writer {
  lines: string[] = [];
  ancestors = new Set<object>();

  prepare(value: unknown, indent: number): Prepared {
    if (value === null || value === undefined) return { kind: "scalar", text: "null" };
    switch (typeof value) {
      case "boolean":
        return { kind: "scalar", text: value ? "true" : "false" };
      case "number":
        return { kind: "scalar", text: formatNumber(value) };
      case "bigint":
        return { kind: "scalar", text: String(value) };
      case "string":
        return { kind: "scalar", text: blockString(value, indent) ?? inlineString(value) };
      case "function":
      case "symbol":
        return { kind: "scalar", text: "null" };
    }
    if (value instanceof Date) {
      return { kind: "scalar", text: Number.isNaN(value.getTime()) ? "null" : value.toISOString() };
    }
    if (value instanceof Uint8Array) return { kind: "scalar", text: "!!binary " + encodeBase64(value) };
    if (Array.isArray(value)) {
      return value.length === 0 ? { kind: "scalar", text: "[]" } : { kind: "seq", items: value };
    }
    const obj = value as Record<string, unknown>;
    if (typeof (obj as { toJSON?: unknown }).toJSON === "function") {
      return this.prepare((obj as { toJSON(): unknown }).toJSON(), indent);
    }
    if (value instanceof Map) {
      const entries: Array<[string, unknown]> = [];
      for (const [k, v] of value) if (keep(v)) entries.push([String(k), v]);
      return entries.length === 0 ? { kind: "scalar", text: "{}" } : { kind: "map", entries };
    }
    if (value instanceof Set) return this.prepare([...value], indent);
    const entries: Array<[string, unknown]> = [];
    for (const key of Object.keys(obj)) {
      const v = obj[key];
      if (keep(v)) entries.push([key, v]);
    }
    return entries.length === 0 ? { kind: "scalar", text: "{}" } : { kind: "map", entries };
  }

  enter(value: unknown): void {
    if (typeof value === "object" && value !== null) {
      if (this.ancestors.has(value)) throw new MdmatterError("cannot stringify data that contains itself (a circular reference)");
      this.ancestors.add(value);
    }
  }

  leave(value: unknown): void {
    if (typeof value === "object" && value !== null) this.ancestors.delete(value);
  }

  /** Writes a mapping whose keys sit at `indent`. `head` replaces the first line's indentation. */
  writeMap(entries: Array<[string, unknown]>, indent: number, head?: string): void {
    entries.forEach(([key, value], i) => {
      const prefix = (i === 0 && head !== undefined ? head : " ".repeat(indent)) + formatKey(key) + ":";
      this.enter(value);
      const p = this.prepare(value, indent + 2);
      if (p.kind === "scalar") this.lines.push(prefix + " " + p.text);
      else if (p.kind === "map") {
        this.lines.push(prefix);
        this.writeMap(p.entries, indent + 2);
      } else {
        this.lines.push(prefix);
        this.writeSeq(p.items, indent + 2);
      }
      this.leave(value);
    });
  }

  /** Writes a sequence whose dashes sit at `indent`. `head` replaces the first line's indentation. */
  writeSeq(items: unknown[], indent: number, head?: string): void {
    items.forEach((value, i) => {
      const prefix = (i === 0 && head !== undefined ? head : " ".repeat(indent)) + "- ";
      this.enter(value);
      const p = this.prepare(value, indent + 2);
      if (p.kind === "scalar") this.lines.push(prefix + p.text);
      else if (p.kind === "map") this.writeMap(p.entries, indent + 2, prefix);
      else this.writeSeq(p.items, indent + 2, prefix);
      this.leave(value);
    });
  }
}

function keep(value: unknown): boolean {
  return value !== undefined && typeof value !== "function" && typeof value !== "symbol";
}

/**
 * Writes a value as YAML. Objects become block mappings, arrays block sequences,
 * dates ISO 8601 timestamps and multi-line strings literal block scalars.
 * Keys whose value is undefined or a function are left out, as JSON.stringify does.
 * The result ends with a line break. An empty object gives "{}\n".
 */
export function stringifyYaml(value: unknown): string {
  const writer = new Writer();
  writer.enter(value);
  const p = writer.prepare(value, 2);
  if (p.kind === "scalar") {
    // A block scalar at the top level needs no extra indentation rules: it's indented by 2.
    writer.lines.push(p.text);
  } else if (p.kind === "map") writer.writeMap(p.entries, 0);
  else writer.writeSeq(p.items, 0);
  return writer.lines.join("\n") + "\n";
}
