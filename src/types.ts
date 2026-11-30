/** A parser and (optionally) a writer for one front matter language. */
export interface Engine {
  /** Turns the text between the delimiters into data. */
  parse(input: string, options?: MatterOptions): unknown;
  /** Turns data into text to put between the delimiters. */
  stringify?(data: Record<string, any>, options?: MatterOptions): string;
}

/** An engine, or just its parse function. */
export type EngineLike = Engine | ((input: string, options?: MatterOptions) => unknown);

export interface MatterOptions {
  /**
   * Read an excerpt from the content. `true` takes the content before the first
   * `excerpt_separator` (by default the opening delimiter, `---`). A string is used
   * as the separator. A function is called with the result and options and can set
   * `file.excerpt` itself.
   */
  excerpt?: boolean | string | ((file: MatterResult, options: MatterOptions) => void);
  /** Separator that ends the excerpt, such as `"<!-- more -->"`. */
  excerpt_separator?: string;
  /** Same as `excerpt_separator`. */
  excerptSeparator?: string;
  /** The delimiters: one string for both, or `[open, close]`. Default `"---"`. */
  delimiters?: string | [string, string] | string[];
  /** The front matter language when the block doesn't name one: `"yaml"` (default), `"toml"` or `"json"`. */
  language?: string;
  /** Your own parse (and stringify) functions by language, such as a full YAML library. */
  engines?: Record<string, EngineLike>;
  /** gray-matter's name for `language`. */
  lang?: string;
  /** gray-matter's name for `delimiters`. */
  delims?: string | [string, string] | string[];
  /** gray-matter's name for `engines`. */
  parsers?: Record<string, EngineLike>;
  /** Other options are passed on to your engines. */
  [key: string]: unknown;
}

/** What `matter()` returns. */
export interface MatterResult<D extends Record<string, any> = Record<string, any>> {
  /** The parsed front matter. `{}` when there is none. */
  data: D;
  /** The text after the front matter (all of the input when there is none). */
  content: string;
  /** The excerpt, when the `excerpt` option is used. `""` otherwise. */
  excerpt: string;
  /** The raw front matter text, as it appears between the delimiters. */
  matter: string;
  /** The front matter language: `"yaml"`, `"toml"`, `"json"` or the one named after the opening delimiter. */
  language: string;
  /** True when a front matter block exists but holds no data (only blank lines or comments). */
  isEmpty: boolean;
  /** The original input, as given. */
  orig: string | Uint8Array;
  /** The original input, set only when `isEmpty` is true (as in gray-matter). */
  empty?: string;
  /** The file path, set by `read()` from `mdmatter/fs`. */
  path?: string;
  /** Writes the result back to a string, with `data` merged over the parsed data. */
  stringify(data?: Record<string, any>, options?: MatterOptions): string;
}

/** The content given to `stringify`: a string, or a result from `matter()`. */
export type StringifyInput = string | { content: string; data?: Record<string, any>; excerpt?: string; language?: string };
