import { hasFrontMatter, language, parse, stringify } from "./matter.js";
import type { MatterOptions, MatterResult, StringifyInput } from "./types.js";

export { MdmatterError } from "./errors.js";
export type { ErrorPosition } from "./errors.js";
export { parse, stringify, hasFrontMatter } from "./matter.js";
export { parseYaml } from "./yaml/parse.js";
export type { YamlParseOptions } from "./yaml/parse.js";
export { stringifyYaml } from "./yaml/stringify.js";
export { parseToml, stringifyToml } from "./toml.js";
export type { TomlParseOptions } from "./toml.js";
export type { Engine, EngineLike, MatterOptions, MatterResult, StringifyInput } from "./types.js";

export interface Matter {
  <D extends Record<string, any> = Record<string, any>>(input: string | Uint8Array, options?: MatterOptions): MatterResult<D>;
  /** Writes `content` with a front matter block holding `data`. */
  stringify(content: StringifyInput, data?: Record<string, any> | null, options?: MatterOptions): string;
  /** True when the input starts with a front matter block. */
  test(input: string | Uint8Array, options?: MatterOptions): boolean;
  /** The language named after the opening delimiter, such as "json" in "---json". */
  language(input: string | Uint8Array, options?: MatterOptions): { raw: string; name: string };
  /** Does nothing. gray-matter caches results; mdmatter doesn't, so there is nothing to clear. */
  clearCache(): void;
}

/**
 * Parses front matter, gray-matter style: `matter(input, options?)` returns
 * `{ data, content, excerpt, matter, language, isEmpty, orig }`.
 */
const matter: Matter = Object.assign(
  <D extends Record<string, any> = Record<string, any>>(input: string | Uint8Array, options?: MatterOptions) =>
    parse<D>(input, options),
  {
    stringify,
    test: hasFrontMatter,
    language,
    clearCache: () => {},
  },
);

export { matter };
export default matter;
