# Changelog

## 1.0.0

First full release: a safe, zero-dependency replacement for gray-matter.

- `matter(input, options?)` (also `parse`) splits and parses front matter and returns gray-matter's result: `{ data, content, excerpt, matter, language, isEmpty, orig }`, plus `empty` for empty blocks and a `stringify()` method. `input` can be a string, a `Uint8Array` or a `Buffer`. A byte order mark is removed and Windows line endings work.
- `matter.stringify(content, data?, options?)` (also `stringify`) writes a front matter block, merging `data` over any front matter the content already has. `matter.test()` (also `hasFrontMatter`) and `matter.language()` work as in gray-matter.
- A built-in YAML 1.2 parser that matches js-yaml 4's default schema: block and flow collections, all scalar styles, block scalars with chomping and indentation indicators, comments, null, booleans, integers, floats, timestamps as `Date`, anchors, aliases, merge keys (`<<`) and the standard tags. Keys that look like numbers or booleans become strings, as in js-yaml.
- A YAML writer that quotes strings only when needed (including values other readers would take for numbers or booleans), writes dates as ISO 8601 and multi-line strings as `|` blocks. Its output reads back to the same data in mdmatter, js-yaml and gray-matter.
- A built-in TOML parser and writer: key/value pairs, dotted and quoted keys, `[tables]`, `[[arrays of tables]]`, all string kinds, integers, floats, booleans, dates, date-times, local times, arrays and inline tables.
- Languages: YAML between `---`, TOML between `+++` and JSON objects at the start of the file (as in Hugo), and `---yaml`, `---toml` and `---json` hints. Pandoc-style YAML blocks that end with `...` work too.
- Options: `excerpt` (true, a separator or a function), `excerpt_separator` (and `excerptSeparator`), `delimiters`, `language` and `engines`, plus gray-matter's `lang`, `delims` and `parsers`.
- Safety: `---js` and `---javascript` blocks are refused instead of evaluated. Keys such as `__proto__` can't change prototypes. Nesting depth, alias expansion and merge-key work are bounded, and parsing time grows in proportion to the input.
- Invalid front matter throws `MdmatterError` with `reason`, `line` and `column` in the file. Markdown without front matter never throws.
- `mdmatter/fs` with `read(path, options?)` and `readAsync(path, options?)` for Node.js.
- ESM and CommonJS builds with TypeScript types. `require("mdmatter")` returns the `matter` function, as with gray-matter.

## 0.0.1

Name reservation. No working code.
