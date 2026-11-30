import { MdmatterError } from "./errors.js";
import { isPlainObject } from "./objects.js";
import { parseToml, stringifyToml } from "./toml.js";
import type { Engine, EngineLike, MatterOptions, MatterResult, StringifyInput } from "./types.js";
import { parseYaml } from "./yaml/parse.js";
import { stringifyYaml } from "./yaml/stringify.js";

const BOM = 0xfeff;
const LANGUAGE_NAME = /^[A-Za-z][A-Za-z0-9_.+-]*$/;
const REFUSED = new Set(["js", "javascript", "coffee", "coffeescript", "cson"]);

interface Settings {
  open: string;
  close: string;
  /** True when the caller chose the delimiters, which turns off Hugo-style detection. */
  customDelimiters: boolean;
  /** The language given in the options, if any. */
  language: string | undefined;
  engines: Record<string, EngineLike>;
  options: MatterOptions;
}

interface Block {
  language: string;
  /** Raw front matter text, as gray-matter returns it in `matter`. */
  matter: string;
  /** Text to give the parser (the same as `matter`, or the JSON object). */
  source: string;
  /** Where the content starts. */
  contentStart: number;
  /** 0-based line in the input where `source` starts. */
  sourceLine: number;
  /** The delimiters in use. */
  open: string;
  close: string;
}

function settings(options: MatterOptions | undefined): Settings {
  const opts = options ?? {};
  const raw = opts.delimiters ?? opts.delims;
  let open = "---";
  let close = "---";
  if (raw !== undefined) {
    const list = Array.isArray(raw) ? raw : [raw];
    if (list.length === 0 || list.length > 2 || list.some((d) => typeof d !== "string" || d === "" || /[\r\n]/.test(d))) {
      throw new MdmatterError("delimiters must be a non-empty string or an array of one or two such strings");
    }
    open = list[0]!;
    close = list[1] ?? open;
  }
  const language = opts.language ?? opts.lang;
  return {
    open,
    close,
    customDelimiters: raw !== undefined,
    language: typeof language === "string" && language !== "" ? language.toLowerCase() : undefined,
    engines: { ...(opts.parsers ?? {}), ...(opts.engines ?? {}) },
    options: opts,
  };
}

function toText(input: unknown): string {
  let str: string;
  if (typeof input === "string") str = input;
  else if (input instanceof Uint8Array) str = new TextDecoder("utf-8").decode(input);
  else throw new TypeError("mdmatter: expected the input to be a string or a Uint8Array (such as a Buffer)");
  return str.charCodeAt(0) === BOM ? str.slice(1) : str;
}

/** True when `str` from `from` to the end of its line holds only spaces and tabs. */
function restOfLineIsBlank(str: string, from: number): boolean {
  for (let i = from; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c === 0x0a) return true;
    if (c === 0x0d && (i + 1 === str.length || str.charCodeAt(i + 1) === 0x0a)) return true;
    if (c !== 0x20 && c !== 0x09) return false;
  }
  return true;
}

/** Index of the line break before a line that is just `marker` (plus spaces), searching from `from`. */
function findClosingLine(str: string, from: number, marker: string): number {
  const needle = "\n" + marker;
  for (let i = str.indexOf(needle, from); i !== -1; i = str.indexOf(needle, i + 1)) {
    if (restOfLineIsBlank(str, i + needle.length)) return i;
  }
  return -1;
}

function endOfLine(str: string, from: number): number {
  const i = str.indexOf("\n", from);
  return i === -1 ? str.length : i + 1;
}

function findDelimitedBlock(str: string, open: string, close: string, defaultLanguage: string): Block | null {
  if (!str.startsWith(open)) return null;
  // "----" is a horizontal rule, not a delimiter.
  if (str.charAt(open.length) === open.charAt(open.length - 1)) return null;

  const lineBreak = str.indexOf("\n", open.length);
  if (lineBreak === -1) return null;
  let restEnd = lineBreak;
  if (str.charCodeAt(restEnd - 1) === 0x0d && restEnd - 1 >= open.length) restEnd--;
  const hint = str.slice(open.length, restEnd).trim();
  if (hint !== "" && !LANGUAGE_NAME.test(hint)) return null;
  const language = hint !== "" ? hint.toLowerCase() : defaultLanguage;

  // The block ends at a line holding just the closing delimiter. For YAML with the
  // default delimiters, YAML's own end marker "..." works too (as in Pandoc).
  const searchFrom = lineBreak;
  let closeAt = findClosingLine(str, searchFrom, close);
  let closeLength = close.length;
  if (close === "---" && open === "---" && (language === "yaml" || language === "yml")) {
    const dots = findClosingLine(str, searchFrom, "...");
    if (dots !== -1 && (closeAt === -1 || dots < closeAt)) {
      closeAt = dots;
      closeLength = 3;
    }
  }
  if (closeAt === -1) return null;


  const matter = str.slice(restEnd, closeAt);
  return {
    language,
    matter,
    source: matter,
    contentStart: endOfLine(str, closeAt + 1 + closeLength),
    sourceLine: 0,
    open,
    close,
  };
}

/** Hugo's JSON front matter: a JSON object at the very start, ending on its own line. */
function findJsonBlock(str: string): Block | null {
  if (str.charCodeAt(0) !== 0x7b) return null;
  let depth = 0;
  let inString = false;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (inString) {
      if (c === 0x5c) i++;
      else if (c === 0x22) inString = false;
      continue;
    }
    if (c === 0x22) inString = true;
    else if (c === 0x7b || c === 0x5b) depth++;
    else if (c === 0x7d || c === 0x5d) {
      depth--;
      if (depth === 0) {
        if (c !== 0x7d || !restOfLineIsBlank(str, i + 1)) return null;
        const text = str.slice(0, i + 1);
        try {
          JSON.parse(text);
        } catch {
          return null; // Not JSON, such as an MDX expression: leave it as content.
        }
        return { language: "json", matter: text, source: text, contentStart: endOfLine(str, i + 1), sourceLine: 0, open: "{", close: "}" };
      }
    }
  }
  return null;
}

function findBlock(str: string, s: Settings): Block | null {
  if (!s.customDelimiters) {
    if (str.startsWith("+++")) return findDelimitedBlock(str, "+++", "+++", s.language ?? "toml");
    if (str.charCodeAt(0) === 0x7b) return findJsonBlock(str);
  }
  const fallback = s.language ?? (s.open === "+++" ? "toml" : "yaml");
  return findDelimitedBlock(str, s.open, s.close, fallback);
}

function isBlank(matter: string): boolean {
  for (const line of matter.split("\n")) {
    const t = line.trim();
    if (t !== "" && !t.startsWith("#")) return false;
  }
  return true;
}

function engineFor(language: string, s: Settings): Engine {
  const custom = s.engines[language] ?? (language === "yml" ? s.engines.yaml : undefined);
  if (custom !== undefined) {
    if (typeof custom === "function") return { parse: custom };
    if (custom && typeof custom.parse === "function") return custom;
    throw new MdmatterError(`the engine for "${language}" must be a function or an object with a parse function`);
  }
  if (REFUSED.has(language)) {
    throw new MdmatterError(
      `mdmatter does not run ${language} front matter, because that would evaluate code from the file. ` +
        `If you trust your files, pass your own parser in the engines option.`,
    );
  }
  const builtIn = BUILT_IN[language];
  if (builtIn) return builtIn;
  throw new MdmatterError(`no parser for front matter language "${language}"; pass one in the engines option`);
}

const BUILT_IN: Record<string, Engine> = {
  yaml: { parse: (input) => parseYaml(input), stringify: (data) => stringifyYaml(data) },
  yml: { parse: (input) => parseYaml(input), stringify: (data) => stringifyYaml(data) },
  toml: { parse: (input) => parseToml(input), stringify: (data) => stringifyToml(data) },
  json: {
    parse: (input) => {
      try {
        return JSON.parse(input);
      } catch (error) {
        throw new MdmatterError(`invalid JSON front matter: ${(error as Error).message}`);
      }
    },
    stringify: (data) => JSON.stringify(data, null, 2),
  },
};

function parseBlock(block: Block, s: Settings): unknown {
  const custom = s.engines[block.language] ?? (block.language === "yml" ? s.engines.yaml : undefined);
  if (custom === undefined) {
    // Built-in parsers report positions in the whole file.
    if (block.language === "yaml" || block.language === "yml") return parseYaml(block.source, { lineOffset: block.sourceLine });
    if (block.language === "toml") return parseToml(block.source, { lineOffset: block.sourceLine });
  }
  return engineFor(block.language, s).parse(block.source, s.options);
}

function makeResult(input: string | Uint8Array, content: string, s: Settings): MatterResult {
  const file = {
    data: {} as Record<string, any>,
    content,
    excerpt: "",
    matter: "",
    language: s.language ?? (s.open === "+++" ? "toml" : "yaml"),
    isEmpty: false,
    orig: input,
  } as MatterResult;
  Object.defineProperty(file, "stringify", {
    value: (data?: Record<string, any>, options?: MatterOptions) =>
      stringify(file, data, { ...s.options, ...options, language: options?.language ?? file.language }),
    enumerable: false,
    writable: true,
    configurable: true,
  });
  return file;
}

function applyExcerpt(file: MatterResult, s: Settings, open: string): void {
  const opts = s.options;
  if (typeof opts.excerpt === "function") {
    opts.excerpt(file, opts);
    return;
  }
  const fromData = typeof file.data.excerpt_separator === "string" ? file.data.excerpt_separator : undefined;
  const sep = fromData || opts.excerpt_separator || opts.excerptSeparator;
  if (sep == null && !opts.excerpt) return;
  const separator = typeof opts.excerpt === "string" ? opts.excerpt : sep || open;
  const index = file.content.indexOf(separator);
  if (index !== -1) file.excerpt = file.content.slice(0, index);
}

/**
 * Splits front matter from the content and parses it.
 * Input without front matter gives `data: {}` and the whole input as `content`.
 * Invalid front matter throws an MdmatterError with the line and column.
 */
export function parse<D extends Record<string, any> = Record<string, any>>(
  input: string | Uint8Array,
  options?: MatterOptions,
): MatterResult<D> {
  const s = settings(options);
  const str = toText(input);
  const block = str === "" ? null : findBlock(str, s);

  if (block === null) {
    const file = makeResult(input, str, s);
    applyExcerpt(file, s, s.open);
    return file as MatterResult<D>;
  }

  const file = makeResult(input, str.slice(block.contentStart), s);
  file.language = block.language;
  file.matter = block.matter;

  if (isBlank(block.source)) {
    // Still refuse code languages, so an empty JavaScript block never looks accepted.
    if (REFUSED.has(block.language) && s.engines[block.language] === undefined) engineFor(block.language, s);
    file.isEmpty = true;
    file.empty = str;
  } else {
    const data = parseBlock(block, s);
    const builtIn = s.engines[block.language] === undefined;
    if (data === null || data === undefined) {
      file.data = {};
    } else if (isPlainObject(data)) {
      file.data = data;
    } else if (builtIn && (block.language === "yaml" || block.language === "yml")) {
      // A Markdown file can start with a horizontal rule and later have a setext
      // heading underline, which looks like a YAML block holding plain text.
      // Data that isn't a mapping means this wasn't front matter: keep it as content.
      const plain = makeResult(input, str, s);
      applyExcerpt(plain, s, s.open);
      return plain as MatterResult<D>;
    } else if (builtIn) {
      throw new MdmatterError(`${block.language.toUpperCase()} front matter must be an object of keys and values`);
    } else {
      file.data = data as Record<string, any>;
    }
  }

  applyExcerpt(file, s, block.open);
  return file as MatterResult<D>;
}

function ensureNewline(str: string): string {
  return str.endsWith("\n") ? str : str + "\n";
}

/**
 * Writes `content` with a front matter block holding `data`.
 * When `content` already has front matter, its data is kept and `data` is merged over it.
 * An empty `data` object writes no block.
 */
export function stringify(input: StringifyInput, data?: Record<string, any> | null, options?: MatterOptions): string {
  let file: { content: string; data: Record<string, any>; excerpt: string; language: string };
  if (typeof input === "string") {
    const parsed = parse(input, options);
    file = parsed;
  } else if (input && typeof input === "object" && typeof input.content === "string") {
    file = { content: input.content, data: input.data ?? {}, excerpt: input.excerpt ?? "", language: input.language ?? "" };
  } else {
    throw new TypeError("mdmatter: expected the content to be a string or an object with a content string");
  }

  const s = settings(options);
  const language = (s.language ?? (file.language || (s.open === "+++" ? "toml" : "yaml"))).toLowerCase();
  const merged = { ...file.data, ...(data ?? {}) };

  const custom = s.engines[language] ?? (language === "yml" ? s.engines.yaml : undefined);
  let text: string;
  if (custom === undefined) {
    const engine = engineFor(language, s);
    text = engine.stringify!(merged, s.options).replace(/\n+$/, "");
  } else {
    const engine = engineFor(language, s);
    if (typeof engine.stringify !== "function") {
      throw new MdmatterError(`the engine for "${language}" has no stringify function`);
    }
    text = engine.stringify(merged, s.options).trim();
  }

  let open = s.open;
  let close = s.close;
  if (!s.customDelimiters && language === "toml") open = close = "+++";

  let out = "";
  if (text !== "{}" && text !== "") out = ensureNewline(open) + ensureNewline(text) + ensureNewline(close);
  if (file.excerpt !== "" && !file.content.includes(file.excerpt.trim())) {
    out += ensureNewline(file.excerpt) + ensureNewline(close);
  }
  return out + ensureNewline(file.content);
}

/** True when the input starts with a front matter block (it is not parsed). */
export function hasFrontMatter(input: string | Uint8Array, options?: MatterOptions): boolean {
  const str = toText(input);
  return str !== "" && findBlock(str, settings(options)) !== null;
}

/**
 * The language named right after the opening delimiter, as in gray-matter:
 * `{ raw: " json", name: "json" }` for "--- json". Empty strings when there is none.
 */
export function language(input: string | Uint8Array, options?: MatterOptions): { raw: string; name: string } {
  const str = toText(input);
  const s = settings(options);
  const open = !s.customDelimiters && str.startsWith("+++") ? "+++" : s.open;
  if (!str.startsWith(open)) return { raw: "", name: "" };
  const lineBreak = str.indexOf("\n", open.length);
  let raw = str.slice(open.length, lineBreak === -1 ? str.length : lineBreak);
  if (raw.endsWith("\r")) raw = raw.slice(0, -1);
  return { raw, name: raw.trim() };
}
