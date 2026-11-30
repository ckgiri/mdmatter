// A YAML 1.2 parser for the YAML people write in front matter.
// It follows js-yaml's default schema so results match js-yaml and gray-matter:
// null, booleans, integers, floats, timestamps, merge keys, anchors and aliases.
// Every step moves forward through the input, so the work is linear in its size,
// and nesting depth, alias expansion and merge work are bounded.

import { MdmatterError } from "../errors.js";
import { setKey } from "../objects.js";

export interface YamlParseOptions {
  /** Added to line numbers in errors, for a block that starts later in a file. */
  lineOffset?: number;
}

const CTX_FLOW_IN = 1;
const CTX_FLOW_OUT = 2;
const CTX_BLOCK_IN = 3;
const CTX_BLOCK_OUT = 4;

const CHOMP_CLIP = 1;
const CHOMP_STRIP = 2;
const CHOMP_KEEP = 3;

const TAG = "tag:yaml.org,2002:";
const TAG_STR = TAG + "str";
const TAG_MERGE = TAG + "merge";

/** Deepest nesting of collections allowed (js-yaml uses the same default). */
export const MAX_DEPTH = 100;
/** Most nodes that aliases may add to a document, against "billion laughs" inputs. */
export const MAX_ALIAS_NODES = 1_000_000;
/** Most keys that merge keys (<<) may copy in one document. */
export const MAX_MERGE_WORK = 100_000;

type Kind = "scalar" | "mapping" | "sequence" | null;

interface Snapshot {
  position: number;
  line: number;
  lineStart: number;
  lineIndent: number;
  firstTabInLine: number;
  tag: string | null;
  anchor: string | null;
  kind: Kind;
  result: unknown;
}

function isEol(c: number): boolean {
  return c === 0x0a || c === 0x0d;
}
function isWhiteSpace(c: number): boolean {
  return c === 0x09 || c === 0x20;
}
function isWsOrEol(c: number): boolean {
  return c === 0x09 || c === 0x20 || c === 0x0a || c === 0x0d;
}
function isFlowIndicator(c: number): boolean {
  return c === 0x2c || c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d;
}
function fromHexCode(c: number): number {
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  const lc = c | 0x20;
  if (lc >= 0x61 && lc <= 0x66) return lc - 0x61 + 10;
  return -1;
}
function escapedHexLen(c: number): number {
  if (c === 0x78) return 2; // x
  if (c === 0x75) return 4; // u
  if (c === 0x55) return 8; // U
  return 0;
}
function fromDecimalCode(c: number): number {
  return c >= 0x30 && c <= 0x39 ? c - 0x30 : -1;
}

/** Characters for the simple escapes in double-quoted scalars, by escape letter. */
const SIMPLE_ESCAPES: Record<number, string> = {
  0x30: String.fromCharCode(0x00), // \0
  0x61: String.fromCharCode(0x07), // \a
  0x62: String.fromCharCode(0x08), // \b
  0x74: String.fromCharCode(0x09), // \t
  0x09: String.fromCharCode(0x09), // \<TAB>
  0x6e: String.fromCharCode(0x0a), // \n
  0x76: String.fromCharCode(0x0b), // \v
  0x66: String.fromCharCode(0x0c), // \f
  0x72: String.fromCharCode(0x0d), // \r
  0x65: String.fromCharCode(0x1b), // \e
  0x20: " ",
  0x22: '"',
  0x2f: "/",
  0x5c: String.fromCharCode(0x5c),
  0x4e: String.fromCharCode(0x85), // \N
  0x5f: String.fromCharCode(0xa0), // \_
  0x4c: String.fromCharCode(0x2028), // \L
  0x50: String.fromCharCode(0x2029), // \P
};

function charFromCodepoint(c: number): string {
  return String.fromCodePoint(c);
}

class State {
  input: string;
  length: number;
  lineOffset: number;
  position = 0;
  line = 0;
  lineStart = 0;
  lineIndent = 0;
  firstTabInLine = -1;
  depth = 0;

  tag: string | null = null;
  anchor: string | null = null;
  kind: Kind = null;
  result: unknown = null;
  /** Source text of the last plain scalar that became a Date, for timestamp keys. */
  dateText: string | null = null;

  anchors: Record<string, unknown> = Object.create(null);
  /** Anchored collections still being read: an alias to one would make a cycle. */
  open = new Set<object>();
  /** Number of nodes in each collection, counting aliased subtrees in full. */
  weights = new WeakMap<object, number>();
  aliasNodes = 0;
  mergeWork = 0;
  /** Undo log for anchors set while trying to read a mapping that starts with properties. */
  anchorLog: Array<{ name: string; had: boolean; value: unknown }> | null = null;

  constructor(input: string, lineOffset: number) {
    this.input = input;
    this.length = input.length;
    this.lineOffset = lineOffset;
  }
}

function fail(state: State, message: string): never {
  throw new MdmatterError(message, {
    line: state.line + 1 + state.lineOffset,
    column: state.position - state.lineStart + 1,
  });
}

function weightOf(state: State, value: unknown): number {
  if (typeof value === "object" && value !== null) return state.weights.get(value) ?? 1;
  return 1;
}

function storeAnchor(state: State, name: string, value: unknown): void {
  if (state.anchorLog) {
    state.anchorLog.push({ name, had: name in state.anchors, value: state.anchors[name] });
  }
  state.anchors[name] = value;
}

function snapshot(state: State): Snapshot {
  return {
    position: state.position,
    line: state.line,
    lineStart: state.lineStart,
    lineIndent: state.lineIndent,
    firstTabInLine: state.firstTabInLine,
    tag: state.tag,
    anchor: state.anchor,
    kind: state.kind,
    result: state.result,
  };
}

function restore(state: State, s: Snapshot): void {
  state.position = s.position;
  state.line = s.line;
  state.lineStart = s.lineStart;
  state.lineIndent = s.lineIndent;
  state.firstTabInLine = s.firstTabInLine;
  state.tag = s.tag;
  state.anchor = s.anchor;
  state.kind = s.kind;
  state.result = s.result;
}

/** Checks a slice of the input for characters YAML doesn't allow, then returns it. */
function capture(state: State, start: number, end: number, quoted: boolean): string {
  const input = state.input;
  for (let i = start; i < end; i++) {
    const c = input.charCodeAt(i);
    if (quoted) {
      if (c < 0x20 && c !== 0x09) badChar(state, i);
      continue;
    }
    if (c < 0x20) {
      if (c !== 0x09 && c !== 0x0a && c !== 0x0d) badChar(state, i);
    } else if (c >= 0x7f && c <= 0x9f) {
      if (c !== 0x85) badChar(state, i);
    } else if (c >= 0xd800) {
      if (c <= 0xdbff) {
        const next = input.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) i++;
        else badChar(state, i);
      } else if (c <= 0xdfff || c === 0xfffe || c === 0xffff) {
        badChar(state, i);
      }
    }
  }
  return input.slice(start, end);
}

function badChar(state: State, at: number): never {
  state.position = at;
  fail(state, "the front matter contains a non-printable character");
}

function readLineBreak(state: State): void {
  const ch = state.input.charCodeAt(state.position);
  if (ch === 0x0a) {
    state.position++;
  } else if (ch === 0x0d) {
    state.position++;
    if (state.input.charCodeAt(state.position) === 0x0a) state.position++;
  } else {
    fail(state, "a line break is expected");
  }
  state.line += 1;
  state.lineStart = state.position;
  state.firstTabInLine = -1;
}

/** Skips spaces, comments and line breaks. Returns how many line breaks it passed. */
function skipSeparationSpace(state: State, allowComments: boolean): number {
  let lineBreaks = 0;
  const input = state.input;
  let ch = input.charCodeAt(state.position);
  while (ch !== 0) {
    while (isWhiteSpace(ch)) {
      if (ch === 0x09 && state.firstTabInLine === -1) state.firstTabInLine = state.position;
      ch = input.charCodeAt(++state.position);
    }
    if (allowComments && ch === 0x23) {
      do {
        ch = input.charCodeAt(++state.position);
      } while (ch !== 0x0a && ch !== 0x0d && ch !== 0);
    }
    if (isEol(ch)) {
      readLineBreak(state);
      ch = input.charCodeAt(state.position);
      lineBreaks++;
      state.lineIndent = 0;
      while (ch === 0x20) {
        state.lineIndent++;
        ch = input.charCodeAt(++state.position);
      }
    } else {
      break;
    }
  }
  return lineBreaks;
}

/** True at a `---` or `...` marker (the caller checks that we are at a line start). */
function testDocumentSeparator(state: State): boolean {
  let p = state.position;
  let ch = state.input.charCodeAt(p);
  if ((ch === 0x2d || ch === 0x2e) && ch === state.input.charCodeAt(p + 1) && ch === state.input.charCodeAt(p + 2)) {
    p += 3;
    ch = state.input.charCodeAt(p);
    if (ch === 0 || isWsOrEol(ch)) return true;
  }
  return false;
}

function foldedBreaks(count: number): string {
  if (count === 1) return " ";
  if (count > 1) return "\n".repeat(count - 1);
  return "";
}

function readPlainScalar(state: State, nodeIndent: number, withinFlow: boolean): boolean {
  const input = state.input;
  let ch = input.charCodeAt(state.position);

  if (
    isWsOrEol(ch) ||
    isFlowIndicator(ch) ||
    ch === 0x23 || // #
    ch === 0x26 || // &
    ch === 0x2a || // *
    ch === 0x21 || // !
    ch === 0x7c || // |
    ch === 0x3e || // >
    ch === 0x27 || // '
    ch === 0x22 || // "
    ch === 0x25 || // %
    ch === 0x40 || // @
    ch === 0x60 // `
  ) {
    return false;
  }
  if (ch === 0x3f || ch === 0x2d) {
    const following = input.charCodeAt(state.position + 1);
    if (isWsOrEol(following) || (withinFlow && isFlowIndicator(following))) return false;
  }

  let result = "";
  let captureStart = state.position;
  let captureEnd = state.position;
  let hasPendingContent = false;
  let savedLine = 0;
  let savedLineStart = 0;
  let savedLineIndent = 0;

  while (ch !== 0) {
    if (ch === 0x3a) {
      const following = input.charCodeAt(state.position + 1);
      if (isWsOrEol(following) || (withinFlow && isFlowIndicator(following))) break;
    } else if (ch === 0x23) {
      const preceding = input.charCodeAt(state.position - 1);
      if (isWsOrEol(preceding)) break;
    } else if ((state.position === state.lineStart && testDocumentSeparator(state)) || (withinFlow && isFlowIndicator(ch))) {
      break;
    } else if (isEol(ch)) {
      savedLine = state.line;
      savedLineStart = state.lineStart;
      savedLineIndent = state.lineIndent;
      skipSeparationSpace(state, false);
      if (state.lineIndent >= nodeIndent) {
        hasPendingContent = true;
        ch = input.charCodeAt(state.position);
        continue;
      } else {
        state.position = captureEnd;
        state.line = savedLine;
        state.lineStart = savedLineStart;
        state.lineIndent = savedLineIndent;
        break;
      }
    }

    if (hasPendingContent) {
      result += capture(state, captureStart, captureEnd, false);
      result += foldedBreaks(state.line - savedLine);
      captureStart = captureEnd = state.position;
      hasPendingContent = false;
    }
    if (!isWhiteSpace(ch)) captureEnd = state.position + 1;
    ch = input.charCodeAt(++state.position);
  }

  result += capture(state, captureStart, captureEnd, false);
  if (result) {
    state.kind = "scalar";
    state.result = result;
    return true;
  }
  return false;
}

function readSingleQuotedScalar(state: State): boolean {
  const input = state.input;
  let ch = input.charCodeAt(state.position);
  if (ch !== 0x27) return false;

  state.kind = "scalar";
  let result = "";
  state.position++;
  let captureStart = state.position;
  let captureEnd = state.position;

  while ((ch = input.charCodeAt(state.position)) !== 0) {
    if (ch === 0x27) {
      result += capture(state, captureStart, state.position, true);
      ch = input.charCodeAt(++state.position);
      if (ch === 0x27) {
        captureStart = state.position;
        state.position++;
        captureEnd = state.position;
      } else {
        state.result = result;
        return true;
      }
    } else if (isEol(ch)) {
      result += capture(state, captureStart, captureEnd, true);
      result += foldedBreaks(skipSeparationSpace(state, false));
      captureStart = captureEnd = state.position;
    } else if (state.position === state.lineStart && testDocumentSeparator(state)) {
      fail(state, "unexpected end of the document within a single quoted scalar");
    } else {
      state.position++;
      if (!isWhiteSpace(ch)) captureEnd = state.position;
    }
  }
  fail(state, "unexpected end of the front matter within a single quoted scalar");
}

function readDoubleQuotedScalar(state: State): boolean {
  const input = state.input;
  let ch = input.charCodeAt(state.position);
  if (ch !== 0x22) return false;

  state.kind = "scalar";
  let result = "";
  state.position++;
  let captureStart = state.position;
  let captureEnd = state.position;

  while ((ch = input.charCodeAt(state.position)) !== 0) {
    if (ch === 0x22) {
      result += capture(state, captureStart, state.position, true);
      state.position++;
      state.result = result;
      return true;
    } else if (ch === 0x5c) {
      result += capture(state, captureStart, state.position, true);
      ch = input.charCodeAt(++state.position);
      let hexLength: number;
      if (isEol(ch)) {
        skipSeparationSpace(state, false);
      } else if (SIMPLE_ESCAPES[ch] !== undefined) {
        result += SIMPLE_ESCAPES[ch];
        state.position++;
      } else if ((hexLength = escapedHexLen(ch)) > 0) {
        let code = 0;
        for (; hexLength > 0; hexLength--) {
          ch = input.charCodeAt(++state.position);
          const digit = fromHexCode(ch);
          if (digit < 0) fail(state, "expected a hexadecimal character");
          code = code * 16 + digit;
        }
        if (code > 0x10ffff) fail(state, "escaped character is out of range");
        result += charFromCodepoint(code);
        state.position++;
      } else {
        fail(state, "unknown escape sequence");
      }
      captureStart = captureEnd = state.position;
    } else if (isEol(ch)) {
      result += capture(state, captureStart, captureEnd, true);
      result += foldedBreaks(skipSeparationSpace(state, false));
      captureStart = captureEnd = state.position;
    } else if (state.position === state.lineStart && testDocumentSeparator(state)) {
      fail(state, "unexpected end of the document within a double quoted scalar");
    } else {
      state.position++;
      if (!isWhiteSpace(ch)) captureEnd = state.position;
    }
  }
  fail(state, "unexpected end of the front matter within a double quoted scalar");
}

function readFlowCollection(state: State, nodeIndent: number): boolean {
  const input = state.input;
  let ch = input.charCodeAt(state.position);
  let terminator: number;
  let isMapping: boolean;
  let result: Record<string, unknown> | unknown[];

  if (ch === 0x5b) {
    terminator = 0x5d;
    isMapping = false;
    result = [];
  } else if (ch === 0x7b) {
    terminator = 0x7d;
    isMapping = true;
    result = {};
  } else {
    return false;
  }

  const tag = state.tag;
  const anchor = state.anchor;
  if (anchor !== null) {
    storeAnchor(state, anchor, result);
    state.open.add(result);
  }
  const overridable: Record<string, true> = Object.create(null);
  let weight = 1;
  let readNext = true;

  ch = input.charCodeAt(++state.position);
  while (ch !== 0) {
    skipSeparationSpace(state, true);
    ch = input.charCodeAt(state.position);

    if (ch === terminator) {
      state.position++;
      state.tag = tag;
      state.anchor = anchor;
      state.kind = isMapping ? "mapping" : "sequence";
      state.result = result;
      state.weights.set(result, weight);
      if (anchor !== null) state.open.delete(result);
      return true;
    } else if (!readNext) {
      fail(state, "missed comma between flow collection entries");
    } else if (ch === 0x2c) {
      fail(state, "expected the node content, but found ','");
    }

    let isPair = false;
    let isExplicitPair = false;
    if (ch === 0x3f) {
      const following = input.charCodeAt(state.position + 1);
      if (isWsOrEol(following)) {
        isPair = isExplicitPair = true;
        state.position++;
        skipSeparationSpace(state, true);
      }
    }

    const line = state.line;
    const lineStart = state.lineStart;
    const pos = state.position;
    composeNode(state, nodeIndent, CTX_FLOW_IN, false, true);
    const keyTag = state.tag;
    const keyNode = state.result;
    const keyDate = state.dateText;
    let valueNode: unknown = null;
    skipSeparationSpace(state, true);
    ch = input.charCodeAt(state.position);

    if ((isExplicitPair || state.line === line) && ch === 0x3a) {
      isPair = true;
      ch = input.charCodeAt(++state.position);
      skipSeparationSpace(state, true);
      composeNode(state, nodeIndent, CTX_FLOW_IN, false, true);
      valueNode = state.result;
    }

    if (isMapping) {
      storePair(state, result as Record<string, unknown>, overridable, keyTag, keyNode, keyDate, valueNode, line, lineStart, pos);
      weight += weightOf(state, valueNode);
    } else if (isPair) {
      const pair = storePair(state, null, Object.create(null), keyTag, keyNode, keyDate, valueNode, line, lineStart, pos);
      const w = 1 + weightOf(state, valueNode);
      state.weights.set(pair, w);
      (result as unknown[]).push(pair);
      weight += w;
    } else {
      (result as unknown[]).push(keyNode);
      weight += weightOf(state, keyNode);
    }

    skipSeparationSpace(state, true);
    ch = input.charCodeAt(state.position);
    if (ch === 0x2c) {
      readNext = true;
      ch = input.charCodeAt(++state.position);
    } else {
      readNext = false;
    }
  }
  fail(state, "unexpected end of the front matter within a flow collection");
}

function readBlockScalar(state: State, nodeIndent: number): boolean {
  const input = state.input;
  let ch = input.charCodeAt(state.position);
  let folding: boolean;
  if (ch === 0x7c) folding = false;
  else if (ch === 0x3e) folding = true;
  else return false;

  let chomping = CHOMP_CLIP;
  let didReadContent = false;
  let detectedIndent = false;
  let textIndent = nodeIndent;
  let emptyLines = 0;
  let atMoreIndented = false;
  let result = "";

  state.kind = "scalar";

  while (ch !== 0) {
    ch = input.charCodeAt(++state.position);
    let digit: number;
    if (ch === 0x2b || ch === 0x2d) {
      if (chomping === CHOMP_CLIP) chomping = ch === 0x2b ? CHOMP_KEEP : CHOMP_STRIP;
      else fail(state, "repeat of a chomping mode indicator");
    } else if ((digit = fromDecimalCode(ch)) >= 0) {
      if (digit === 0) fail(state, "bad explicit indentation width of a block scalar; it cannot be less than one");
      else if (!detectedIndent) {
        textIndent = nodeIndent + digit - 1;
        detectedIndent = true;
      } else fail(state, "repeat of an indentation width indicator");
    } else {
      break;
    }
  }

  if (isWhiteSpace(ch)) {
    do {
      ch = input.charCodeAt(++state.position);
    } while (isWhiteSpace(ch));
    if (ch === 0x23) {
      do {
        ch = input.charCodeAt(++state.position);
      } while (!isEol(ch) && ch !== 0);
    }
  }
  if (!isEol(ch) && ch !== 0) fail(state, "unexpected character after a block scalar indicator");

  while (ch !== 0) {
    readLineBreak(state);
    state.lineIndent = 0;
    ch = input.charCodeAt(state.position);

    while ((!detectedIndent || state.lineIndent < textIndent) && ch === 0x20) {
      state.lineIndent++;
      ch = input.charCodeAt(++state.position);
    }
    if (!detectedIndent && state.lineIndent > textIndent) textIndent = state.lineIndent;

    if (isEol(ch)) {
      emptyLines++;
      continue;
    }
    if (!detectedIndent && textIndent === 0 && ch !== 0) {
      fail(state, "missing indentation for block scalar");
    }

    // End of the scalar.
    if (state.lineIndent < textIndent || ch === 0) {
      if (chomping === CHOMP_KEEP) {
        result += "\n".repeat(didReadContent ? 1 + emptyLines : emptyLines);
      } else if (chomping === CHOMP_CLIP) {
        if (didReadContent) result += "\n";
      }
      break;
    }

    if (folding) {
      if (isWhiteSpace(ch)) {
        atMoreIndented = true;
        result += "\n".repeat(didReadContent ? 1 + emptyLines : emptyLines);
      } else if (atMoreIndented) {
        atMoreIndented = false;
        result += "\n".repeat(emptyLines + 1);
      } else if (emptyLines === 0) {
        if (didReadContent) result += " ";
      } else {
        result += "\n".repeat(emptyLines);
      }
    } else {
      result += "\n".repeat(didReadContent ? 1 + emptyLines : emptyLines);
    }

    didReadContent = true;
    detectedIndent = true;
    emptyLines = 0;
    const captureStart = state.position;
    while (!isEol(ch) && ch !== 0) ch = input.charCodeAt(++state.position);
    result += capture(state, captureStart, state.position, false);
  }

  state.result = result;
  return true;
}

function readBlockSequence(state: State, nodeIndent: number): boolean {
  // A tab before this token means it can't start a block collection.
  if (state.firstTabInLine !== -1) return false;

  const input = state.input;
  const tag = state.tag;
  const anchor = state.anchor;
  const result: unknown[] = [];
  let detected = false;
  let weight = 1;
  if (anchor !== null) {
    storeAnchor(state, anchor, result);
    state.open.add(result);
  }

  let ch = input.charCodeAt(state.position);
  while (ch !== 0) {
    if (state.firstTabInLine !== -1) {
      state.position = state.firstTabInLine;
      fail(state, "tab characters must not be used in indentation");
    }
    if (ch !== 0x2d) break;
    const following = input.charCodeAt(state.position + 1);
    if (!isWsOrEol(following)) break;

    detected = true;
    state.position++;

    if (skipSeparationSpace(state, true)) {
      if (state.lineIndent <= nodeIndent) {
        result.push(null);
        weight++;
        ch = input.charCodeAt(state.position);
        continue;
      }
    }

    const line = state.line;
    composeNode(state, nodeIndent, CTX_BLOCK_IN, false, true);
    result.push(state.result);
    weight += weightOf(state, state.result);
    skipSeparationSpace(state, true);
    ch = input.charCodeAt(state.position);

    if ((state.line === line || state.lineIndent > nodeIndent) && ch !== 0) {
      fail(state, "bad indentation of a sequence entry");
    } else if (state.lineIndent < nodeIndent) {
      break;
    }
  }

  if (anchor !== null) state.open.delete(result);
  if (detected) {
    state.tag = tag;
    state.anchor = anchor;
    state.kind = "sequence";
    state.result = result;
    state.weights.set(result, weight);
    return true;
  }
  return false;
}

function readBlockMapping(state: State, nodeIndent: number, flowIndent: number): boolean {
  if (state.firstTabInLine !== -1) return false;

  const input = state.input;
  const tag = state.tag;
  const anchor = state.anchor;
  const result: Record<string, unknown> = {};
  const overridable: Record<string, true> = Object.create(null);
  let keyTag: string | null = null;
  let keyNode: unknown = null;
  let keyDate: string | null = null;
  let valueNode: unknown = null;
  let atExplicitKey = false;
  let detected = false;
  let allowCompact = false;
  let keyLine = 0;
  let keyLineStart = 0;
  let keyPos = 0;
  let weight = 1;

  if (anchor !== null) {
    storeAnchor(state, anchor, result);
    state.open.add(result);
  }

  const store = (value: unknown) => {
    storePair(state, result, overridable, keyTag, keyNode, keyDate, value, keyLine, keyLineStart, keyPos);
    weight += weightOf(state, value);
    keyTag = keyNode = valueNode = keyDate = null;
  };

  let ch = input.charCodeAt(state.position);
  while (ch !== 0) {
    if (!atExplicitKey && state.firstTabInLine !== -1) {
      state.position = state.firstTabInLine;
      fail(state, "tab characters must not be used in indentation");
    }

    const following = input.charCodeAt(state.position + 1);
    const line = state.line;

    if ((ch === 0x3f || ch === 0x3a) && isWsOrEol(following)) {
      // Explicit notation: "? key" then ": value".
      if (ch === 0x3f) {
        if (atExplicitKey) store(null);
        detected = true;
        atExplicitKey = true;
        allowCompact = true;
      } else if (atExplicitKey) {
        atExplicitKey = false;
        allowCompact = true;
      } else {
        fail(state, "incomplete explicit mapping pair; a key node is missed");
      }
      state.position += 1;
      ch = following;
    } else {
      // Implicit notation: a key on one line, then ":", then the value.
      keyLine = state.line;
      keyLineStart = state.lineStart;
      keyPos = state.position;

      if (!composeNode(state, flowIndent, CTX_FLOW_OUT, false, true)) break;

      if (state.line === line) {
        ch = input.charCodeAt(state.position);
        while (isWhiteSpace(ch)) ch = input.charCodeAt(++state.position);

        if (ch === 0x3a) {
          ch = input.charCodeAt(++state.position);
          if (!isWsOrEol(ch) && ch !== 0) {
            fail(state, "a space is expected after the colon in a mapping");
          }
          if (atExplicitKey) store(null);
          detected = true;
          atExplicitKey = false;
          allowCompact = false;
          keyTag = state.tag;
          keyNode = state.result;
          keyDate = state.dateText;
        } else if (detected) {
          fail(state, "can not read an implicit mapping pair; a colon is missed");
        } else {
          state.tag = tag;
          state.anchor = anchor;
          if (anchor !== null) state.open.delete(result);
          return true; // Keep the result of composeNode.
        }
      } else if (detected) {
        fail(state, "can not read a block mapping entry; a multiline key may not be an implicit key");
      } else {
        state.tag = tag;
        state.anchor = anchor;
        if (anchor !== null) state.open.delete(result);
        return true; // Keep the result of composeNode.
      }
    }

    // Common code for both notations.
    if (state.line === line || state.lineIndent > nodeIndent) {
      if (atExplicitKey) {
        keyLine = state.line;
        keyLineStart = state.lineStart;
        keyPos = state.position;
      }
      if (composeNode(state, nodeIndent, CTX_BLOCK_OUT, true, allowCompact)) {
        if (atExplicitKey) {
          keyNode = state.result;
          keyTag = state.tag;
          keyDate = state.dateText;
        } else {
          valueNode = state.result;
        }
      }
      if (!atExplicitKey) store(valueNode);
      skipSeparationSpace(state, true);
      ch = input.charCodeAt(state.position);
    }

    if (state.line === line && ch !== 0) {
      unexpectedOnLine(state, ch);
    } else if (state.lineIndent > nodeIndent && ch !== 0) {
      fail(state, "bad indentation of a mapping entry");
    } else if (state.lineIndent < nodeIndent) {
      break;
    }
  }

  if (atExplicitKey) store(null);
  if (anchor !== null) state.open.delete(result);

  if (detected) {
    state.tag = tag;
    state.anchor = anchor;
    state.kind = "mapping";
    state.result = result;
    state.weights.set(result, weight);
  }
  return detected;
}

/** Explains text left over on a line after a mapping value. */
function unexpectedOnLine(state: State, ch: number): never {
  if (ch === 0x3a) fail(state, 'unexpected ":" after a value; quote values that contain ": "');
  if (ch === 0x2d) fail(state, "a list can't start on the same line as its key; put each \"- item\" on its own line");
  if (ch === 0x40 || ch === 0x60 || ch === 0x25) {
    fail(state, `a plain value can't start with "${String.fromCharCode(ch)}"; put the value in quotes`);
  }
  fail(state, "unexpected text after a value; put the whole value in quotes");
}

function keyToString(state: State, keyNode: unknown, keyDate: string | null): string {
  if (Array.isArray(keyNode)) {
    const parts = keyNode.map((item) => {
      if (Array.isArray(item)) fail(state, "nested arrays are not supported inside keys");
      if (item !== null && typeof item === "object" && !(item instanceof Date)) return "[object Object]";
      return item;
    });
    return String(parts);
  }
  if (keyNode instanceof Date) return keyDate ?? keyNode.toISOString();
  if (keyNode !== null && typeof keyNode === "object") return "[object Object]";
  return String(keyNode);
}

function storePair(
  state: State,
  target: Record<string, unknown> | null,
  overridable: Record<string, true>,
  keyTag: string | null,
  keyNode: unknown,
  keyDate: string | null,
  valueNode: unknown,
  line: number,
  lineStart: number,
  pos: number,
): Record<string, unknown> {
  const result = target ?? {};

  if (keyTag === TAG_MERGE) {
    if (Array.isArray(valueNode)) {
      if (valueNode.length > 100) fail(state, "too many mappings in one merge key");
      for (const source of valueNode) mergeMappings(state, result, source, overridable);
    } else {
      mergeMappings(state, result, valueNode, overridable);
    }
    return result;
  }

  const key = keyToString(state, keyNode, keyDate);
  if (!(key in overridable) && Object.prototype.hasOwnProperty.call(result, key)) {
    state.line = line;
    state.lineStart = lineStart;
    state.position = pos;
    fail(state, `duplicated mapping key "${key.length > 40 ? key.slice(0, 40) + "..." : key}"`);
  }
  setKey(result, key, valueNode);
  delete overridable[key];
  return result;
}

function mergeMappings(state: State, target: Record<string, unknown>, source: unknown, overridable: Record<string, true>): void {
  if (source === null || typeof source !== "object" || Array.isArray(source) || source instanceof Date) {
    fail(state, "cannot merge mappings; the merged value is not a mapping");
  }
  if (++state.mergeWork > MAX_MERGE_WORK) fail(state, "too much work merging mappings with <<");
  for (const key of Object.keys(source)) {
    if (++state.mergeWork > MAX_MERGE_WORK) fail(state, "too much work merging mappings with <<");
    if (!Object.prototype.hasOwnProperty.call(target, key)) {
      setKey(target, key, (source as Record<string, unknown>)[key]);
      overridable[key] = true;
    }
  }
}

function readTagProperty(state: State): boolean {
  const input = state.input;
  let ch = input.charCodeAt(state.position);
  if (ch !== 0x21) return false;
  if (state.tag !== null) fail(state, "duplication of a tag property");

  ch = input.charCodeAt(++state.position);
  let isVerbatim = false;
  let isNamed = false;
  let handle = "!";

  if (ch === 0x3c) {
    isVerbatim = true;
    ch = input.charCodeAt(++state.position);
  } else if (ch === 0x21) {
    isNamed = true;
    handle = "!!";
    ch = input.charCodeAt(++state.position);
  }

  let start = state.position;
  let name: string;
  if (isVerbatim) {
    do {
      ch = input.charCodeAt(++state.position);
    } while (ch !== 0 && ch !== 0x3e && !isEol(ch));
    if (ch !== 0x3e) fail(state, "unexpected end of a verbatim tag");
    name = input.slice(start, state.position);
    ch = input.charCodeAt(++state.position);
  } else {
    while (ch !== 0 && !isWsOrEol(ch)) {
      if (ch === 0x21) {
        if (!isNamed) {
          handle = input.slice(start - 1, state.position + 1);
          if (!/^(?:!|!!|![0-9A-Za-z-]+!)$/.test(handle)) fail(state, "named tag handle cannot contain such characters");
          isNamed = true;
          start = state.position + 1;
        } else {
          fail(state, "tag suffix cannot contain exclamation marks");
        }
      }
      ch = input.charCodeAt(++state.position);
    }
    name = input.slice(start, state.position);
    if (/[,[\]{}]/.test(name)) fail(state, "tag suffix cannot contain flow indicator characters");
  }

  if (isVerbatim) {
    state.tag = name;
  } else if (handle === "!" && !isNamed) {
    state.tag = name === "" ? "!" : "!" + name;
  } else if (handle === "!!") {
    state.tag = TAG + name;
  } else {
    fail(state, `undeclared tag handle "${handle}"`);
  }
  return true;
}

function readName(state: State): string {
  const input = state.input;
  const start = state.position;
  let ch = input.charCodeAt(state.position);
  while (ch !== 0 && !isWsOrEol(ch) && !isFlowIndicator(ch)) ch = input.charCodeAt(++state.position);
  return input.slice(start, state.position);
}

function readAnchorProperty(state: State): boolean {
  if (state.input.charCodeAt(state.position) !== 0x26) return false;
  if (state.anchor !== null) fail(state, "duplication of an anchor property");
  state.position++;
  const name = readName(state);
  if (name === "") fail(state, "name of an anchor must contain at least one character");
  state.anchor = name;
  return true;
}

function readAlias(state: State): boolean {
  if (state.input.charCodeAt(state.position) !== 0x2a) return false;
  state.position++;
  const name = readName(state);
  if (name === "") fail(state, "name of an alias must contain at least one character");
  if (!(name in state.anchors)) fail(state, `unidentified alias "${name}"`);
  const value = state.anchors[name];
  if (typeof value === "object" && value !== null && state.open.has(value)) {
    fail(state, `alias "${name}" refers to a node that contains it`);
  }
  state.aliasNodes += weightOf(state, value);
  if (state.aliasNodes > MAX_ALIAS_NODES) fail(state, "too many alias expansions");
  state.result = value;
  state.dateText = null;
  skipSeparationSpace(state, true);
  return true;
}

function composeNode(
  state: State,
  parentIndent: number,
  nodeContext: number,
  allowToSeek: boolean,
  allowCompact: boolean,
): boolean {
  if (state.depth >= MAX_DEPTH) fail(state, `nesting is deeper than ${MAX_DEPTH} levels`);
  state.depth += 1;

  let indentStatus = 1; // 1: deeper than parent, 0: same, -1: less
  let atNewLine = false;
  let hasContent = false;
  let propertyStart: Snapshot | null = null;

  state.tag = null;
  state.anchor = null;
  state.kind = null;
  state.result = null;
  state.dateText = null;

  const allowBlockStyles = nodeContext === CTX_BLOCK_OUT || nodeContext === CTX_BLOCK_IN;
  const allowBlockScalars = allowBlockStyles;
  let allowBlockCollections = allowBlockStyles;

  const updateIndentStatus = () => {
    if (state.lineIndent > parentIndent) indentStatus = 1;
    else if (state.lineIndent === parentIndent) indentStatus = 0;
    else indentStatus = -1;
  };

  if (allowToSeek && skipSeparationSpace(state, true)) {
    atNewLine = true;
    updateIndentStatus();
  }

  if (indentStatus === 1) {
    for (;;) {
      const ch = state.input.charCodeAt(state.position);
      const before = snapshot(state);
      // A repeated property after a line break can start a nested block mapping.
      if (atNewLine && ((ch === 0x21 && state.tag !== null) || (ch === 0x26 && state.anchor !== null))) break;
      if (!readTagProperty(state) && !readAnchorProperty(state)) break;
      if (propertyStart === null) propertyStart = before;
      if (skipSeparationSpace(state, true)) {
        atNewLine = true;
        allowBlockCollections = allowBlockStyles;
        updateIndentStatus();
      } else {
        allowBlockCollections = false;
      }
    }
  }

  if (allowBlockCollections) allowBlockCollections = atNewLine || allowCompact;

  if (indentStatus === 1 || nodeContext === CTX_BLOCK_OUT) {
    const flowIndent = nodeContext === CTX_FLOW_IN || nodeContext === CTX_FLOW_OUT ? parentIndent : parentIndent + 1;
    const blockIndent = state.position - state.lineStart;

    if (indentStatus === 1) {
      if (
        (allowBlockCollections && (readBlockSequence(state, blockIndent) || readBlockMapping(state, blockIndent, flowIndent))) ||
        readFlowCollection(state, flowIndent)
      ) {
        hasContent = true;
      } else {
        const ch = state.input.charCodeAt(state.position);
        if (
          propertyStart !== null &&
          allowBlockStyles &&
          !allowBlockCollections &&
          ch !== 0x7c &&
          ch !== 0x3e &&
          tryBlockMappingFromProperty(state, propertyStart, flowIndent)
        ) {
          hasContent = true;
        } else {
          if (
            (allowBlockScalars && readBlockScalar(state, flowIndent)) ||
            readSingleQuotedScalar(state) ||
            readDoubleQuotedScalar(state)
          ) {
            hasContent = true;
          } else if (readAlias(state)) {
            hasContent = true;
            if (state.tag !== null || state.anchor !== null) fail(state, "an alias can't have a tag or an anchor");
          } else if (readPlainScalar(state, flowIndent, nodeContext === CTX_FLOW_IN)) {
            hasContent = true;
            if (state.tag === null) state.tag = "?";
          }
        }
      }
    } else if (indentStatus === 0) {
      // Block sequences may sit at the same indentation as their parent key.
      hasContent = allowBlockCollections && readBlockSequence(state, blockIndent);
    }
  }
  if (state.tag !== null) resolveTag(state);
  if (state.anchor !== null) storeAnchor(state, state.anchor, state.result);

  state.depth -= 1;
  return state.tag !== null || state.anchor !== null || hasContent;
}

function tryBlockMappingFromProperty(state: State, propertyStart: Snapshot, flowIndent: number): boolean {
  const fallback = snapshot(state);
  const outerLog = state.anchorLog;
  const log: NonNullable<State["anchorLog"]> = [];
  state.anchorLog = log;
  restore(state, propertyStart);
  state.tag = null;
  state.anchor = null;
  state.kind = null;
  state.result = null;
  const nodeIndent = propertyStart.position - propertyStart.lineStart;

  let ok = false;
  try {
    ok = readBlockMapping(state, nodeIndent, flowIndent) && state.kind === "mapping";
  } finally {
    state.anchorLog = outerLog;
  }
  if (ok) {
    if (outerLog) outerLog.push(...log);
    return true;
  }
  for (let i = log.length - 1; i >= 0; i--) {
    const entry = log[i]!;
    if (entry.had) state.anchors[entry.name] = entry.value;
    else delete state.anchors[entry.name];
  }
  restore(state, fallback);
  return false;
}

// ---------------------------------------------------------------------------
// Scalar types, as in js-yaml's default schema.

function isDec(c: number): boolean {
  return c >= 0x30 && c <= 0x39;
}

function resolveInteger(data: string): number | undefined {
  const max = data.length;
  if (!max) return undefined;
  let index = 0;
  let ch = data[index];
  let sign = 1;
  if (ch === "-" || ch === "+") {
    if (ch === "-") sign = -1;
    ch = data[++index];
  }
  if (ch === "0") {
    if (index + 1 === max) return 0;
    const prefix = data[index + 1];
    let radix = 0;
    let valid: (c: number) => boolean = isDec;
    if (prefix === "b") {
      radix = 2;
      valid = (c) => c === 0x30 || c === 0x31;
    } else if (prefix === "x") {
      radix = 16;
      valid = (c) => fromHexCode(c) >= 0;
    } else if (prefix === "o") {
      radix = 8;
      valid = (c) => c >= 0x30 && c <= 0x37;
    }
    if (radix) {
      const digits = data.slice(index + 2);
      if (!digits) return undefined;
      for (let i = 0; i < digits.length; i++) if (!valid(digits.charCodeAt(i))) return undefined;
      const n = sign * parseInt(digits, radix);
      return isFinite(n) ? n : undefined;
    }
  }
  if (index >= max) return undefined;
  for (let i = index; i < max; i++) if (!isDec(data.charCodeAt(i))) return undefined;
  const n = sign * parseInt(data.slice(index), 10);
  return isFinite(n) ? n : undefined;
}

const FLOAT_PATTERN = /^(?:[-+]?[0-9]+(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?|\.[0-9]+(?:[eE][-+]?[0-9]+)?|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;

function resolveFloat(data: string): number | undefined {
  if (!FLOAT_PATTERN.test(data)) return undefined;
  let value = data.toLowerCase();
  const sign = value[0] === "-" ? -1 : 1;
  if (value[0] === "-" || value[0] === "+") value = value.slice(1);
  if (value === ".inf") return sign === 1 ? Infinity : -Infinity;
  if (value === ".nan") return NaN;
  const n = sign * parseFloat(value);
  return isFinite(n) ? n : undefined;
}

const DATE_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const TIMESTAMP_PATTERN =
  /^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:[Tt]|[ \t]+)([0-9]{1,2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]*))?(?:[ \t]*(Z|([-+])([0-9]{1,2})(?::([0-9]{2}))?))?$/;

function resolveTimestamp(data: string): Date | undefined {
  if (data.length < 10 || data.length > 64) return undefined;
  let m = DATE_PATTERN.exec(data);
  if (m) return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  m = TIMESTAMP_PATTERN.exec(data);
  if (!m) return undefined;
  let fraction = 0;
  if (m[7]) fraction = +m[7].slice(0, 3).padEnd(3, "0");
  const date = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!, fraction));
  if (m[9]) {
    let delta = (+m[10]! * 60 + +(m[11] || 0)) * 60000;
    if (m[9] === "-") delta = -delta;
    date.setTime(date.getTime() - delta);
  }
  return date;
}

function resolveNull(data: string): boolean {
  return data === "~" || data === "null" || data === "Null" || data === "NULL";
}

function resolveBool(data: string): boolean | undefined {
  if (data === "true" || data === "True" || data === "TRUE") return true;
  if (data === "false" || data === "False" || data === "FALSE") return false;
  return undefined;
}

/** True when a plain (unquoted) scalar with this text would not be read back as this string. */
export function isAmbiguousPlain(data: string): boolean {
  if (data === "" || data === "<<" || resolveNull(data) || resolveBool(data) !== undefined) return true;
  const c = data.charCodeAt(0);
  if (isDec(c) || c === 0x2d || c === 0x2b || c === 0x2e) {
    return resolveInteger(data) !== undefined || resolveFloat(data) !== undefined || resolveTimestamp(data) !== undefined;
  }
  return false;
}

/** Resolves a plain (unquoted) scalar to null, a boolean, a number, a Date or a string. */
function resolvePlain(state: State, data: string): unknown {
  if (data === "" || resolveNull(data)) return null;
  const b = resolveBool(data);
  if (b !== undefined) return b;
  const c = data.charCodeAt(0);
  // Numbers and dates start with a digit, a sign or a dot.
  if (isDec(c) || c === 0x2d || c === 0x2b || c === 0x2e) {
    const i = resolveInteger(data);
    if (i !== undefined) return i;
    const f = resolveFloat(data);
    if (f !== undefined) return f;
    const d = resolveTimestamp(data);
    if (d !== undefined) {
      state.dateText = data;
      return d;
    }
  }
  if (data === "<<") {
    state.tag = TAG_MERGE;
    return data;
  }
  return data;
}

function resolveTag(state: State): void {
  const tag = state.tag!;
  const value = state.result;

  if (tag === "?") {
    state.tag = null;
    state.result = resolvePlain(state, value as string);
    return;
  }
  if (tag === "!") {
    // Non-specific tag: keep the value as it is (a string for scalars).
    return;
  }

  const scalar = (kindOk: boolean) => {
    if (value !== null && state.kind !== "scalar") {
      fail(state, `unacceptable node kind for !<${tag}> tag; it should be "scalar", not "${state.kind}"`);
    }
    if (!kindOk) fail(state, `cannot resolve a node with !<${tag}> explicit tag`);
  };

  switch (tag) {
    case TAG_STR:
      scalar(true);
      state.result = value === null ? "" : value;
      return;
    case TAG + "null":
      scalar(value === null || resolveNull(value as string));
      state.result = null;
      return;
    case TAG + "bool": {
      const b = value === null ? undefined : resolveBool(value as string);
      scalar(b !== undefined);
      state.result = b;
      return;
    }
    case TAG + "int": {
      const n = value === null ? undefined : resolveInteger(value as string);
      scalar(n !== undefined);
      state.result = n;
      return;
    }
    case TAG + "float": {
      const n = value === null ? undefined : resolveFloat(value as string);
      scalar(n !== undefined);
      state.result = n;
      return;
    }
    case TAG + "timestamp": {
      const d = value === null ? undefined : resolveTimestamp(value as string);
      scalar(d !== undefined);
      state.dateText = value as string;
      state.result = d;
      return;
    }
    case TAG_MERGE:
      scalar(value === null || value === "<<");
      return;
    case TAG + "map":
      if (value !== null && state.kind !== "mapping") {
        fail(state, `unacceptable node kind for !<${tag}> tag; it should be "mapping", not "${state.kind}"`);
      }
      if (value === null) state.result = {};
      return;
    case TAG + "seq":
      if (value !== null && state.kind !== "sequence") {
        fail(state, `unacceptable node kind for !<${tag}> tag; it should be "sequence", not "${state.kind}"`);
      }
      if (value === null) state.result = [];
      return;
  }
  if (tag === TAG + "binary") {
    const bytes = value === null ? undefined : decodeBase64(value as string);
    scalar(bytes !== undefined);
    state.result = bytes;
    return;
  }
  if (tag === TAG + "omap" || tag === TAG + "pairs" || tag === TAG + "set") {
    fail(state, `the !!${tag.slice(TAG.length)} tag is not supported; pass a full YAML library in the engines option`);
  }
  fail(state, `unknown tag !<${tag}>`);
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Decodes base64 for !!binary, ignoring line breaks and spaces. */
function decodeBase64(text: string): Uint8Array | undefined {
  const out: number[] = [];
  let bits = 0;
  let count = 0;
  let padding = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (isWsOrEol(c)) continue;
    if (c === 0x3d) {
      padding++;
      continue;
    }
    const v = BASE64.indexOf(text[i]!);
    if (v < 0 || padding > 0) return undefined;
    bits = ((bits << 6) | v) & 0xffff;
    count += 6;
    if (count >= 8) {
      count -= 8;
      out.push((bits >> count) & 0xff);
    }
  }
  if (padding > 2) return undefined;
  return new Uint8Array(out);
}

// ---------------------------------------------------------------------------

/**
 * Parses one YAML document and returns its value: an object, an array,
 * a scalar, or null for an empty document. Throws MdmatterError on invalid YAML.
 */
export function parseYaml(source: string, options: YamlParseOptions = {}): unknown {
  let input = String(source);
  if (input.indexOf(String.fromCharCode(0)) !== -1) {
    const at = input.indexOf(String.fromCharCode(0));
    const before = input.slice(0, at);
    const line = before.split("\n").length;
    throw new MdmatterError("null byte is not allowed in front matter", {
      line: line + (options.lineOffset ?? 0),
      column: at - before.lastIndexOf("\n"),
    });
  }
  if (input.charCodeAt(0) === 0xfeff) input = input.slice(1);
  if (input.length !== 0) {
    const last = input.charCodeAt(input.length - 1);
    if (last !== 0x0a && last !== 0x0d) input += "\n";
  }
  input += String.fromCharCode(0);

  const state = new State(input, options.lineOffset ?? 0);
  return readDocument(state);
}

function readDocument(state: State): unknown {
  const input = state.input;
  skipSeparationSpace(state, true);

  if (state.lineIndent === 0 && input.charCodeAt(state.position) === 0x25 && state.position === state.lineStart) {
    fail(state, "YAML directives (%) are not supported in front matter");
  }

  if (
    state.position === state.lineStart &&
    input.charCodeAt(state.position) === 0x2d &&
    input.charCodeAt(state.position + 1) === 0x2d &&
    input.charCodeAt(state.position + 2) === 0x2d &&
    (state.input.charCodeAt(state.position + 3) === 0 || isWsOrEol(state.input.charCodeAt(state.position + 3)))
  ) {
    state.position += 3;
    skipSeparationSpace(state, true);
  }

  composeNode(state, state.lineIndent - 1, CTX_BLOCK_OUT, false, true);
  const result = state.result;
  skipSeparationSpace(state, true);

  if (state.position === state.lineStart && testDocumentSeparator(state)) {
    if (input.charCodeAt(state.position) === 0x2e) {
      state.position += 3;
      skipSeparationSpace(state, true);
      if (state.position < state.length - 1) {
        fail(state, "front matter must hold a single YAML document");
      }
      return result;
    }
    fail(state, "front matter must hold a single YAML document");
  }
  if (state.position < state.length - 1) {
    fail(state, "end of the front matter or a document separator is expected");
  }
  return result;
}
