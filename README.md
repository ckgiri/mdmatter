<div align="center">

<h1>mdmatter</h1>

<h3>Parse and write front matter in Markdown files, with zero dependencies.</h3>

<p>
  <a href="https://www.npmjs.com/package/mdmatter"><img src="https://img.shields.io/npm/v/mdmatter?color=blue" alt="npm version"></a>
  <a href="https://github.com/ckgiri/mdmatter/actions/workflows/ci.yml"><img src="https://github.com/ckgiri/mdmatter/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/mdmatter?activeTab=dependencies"><img src="https://img.shields.io/badge/dependencies-0-brightgreen" alt="zero dependencies"></a>
  <a href="https://www.npmjs.com/package/mdmatter"><img src="https://img.shields.io/npm/types/mdmatter" alt="TypeScript types included"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/mdmatter" alt="MIT license"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/contributions-welcome-brightgreen" alt="contributions welcome"></a>
</p>

<p>
  <a href="#installation">Installation</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#switching-from-gray-matter">Switching from gray-matter</a> ·
  <a href="#safety">Safety</a> ·
  <a href="#supported-yaml">Supported YAML</a> ·
  <a href="#api">API</a> ·
  <a href="#options">Options</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="#sponsors">Sponsors</a>
</p>

</div>

**mdmatter** is a lightweight, zero-dependency library that reads and writes front matter: the YAML block at the top of a Markdown file (or TOML and JSON, as Hugo uses). It returns the same result as gray-matter, so you can switch by changing the import. It never runs code from a file, objects can't be polluted through it, and hostile input fails fast with a clear error.

```js
import matter from "mdmatter";

const file = matter("---\ntitle: Hello\ntags: [news, release]\n---\n# Hello\n");
file.data;    // { title: "Hello", tags: ["news", "release"] }
file.content; // "# Hello\n"
```

## ✨ Features

- 🔁 **gray-matter compatible**: same call, same `{ data, content, excerpt, matter, language, isEmpty, orig }` result
- 📝 **Read and write**: `matter()` parses, `matter.stringify()` writes the block back
- 🧩 **Built-in YAML parser**: the YAML people write in front matter, with the same results as js-yaml
- 🌐 **YAML, TOML and JSON**: `---` blocks, Hugo's `+++` TOML and `{ }` JSON, and `---toml` / `---json` hints
- 📅 **Real dates**: `2024-01-15` and full timestamps become `Date` objects, as in gray-matter
- ✂️ **Excerpts**: the text before a separator such as `<!-- more -->`
- 🛡️ **Safe by default**: no `eval`, no prototype pollution, bounded work on hostile input
- 📍 **Clear errors**: invalid front matter throws `MdmatterError` with the line and column in the file
- 🔌 **Pluggable**: pass a full YAML library, or any parser, per language
- 🌍 **Runs anywhere**: Node.js and browsers, using only standard JavaScript; `mdmatter/fs` adds file reading in Node
- 📦 **Zero dependencies**: about 14 KB minified and gzipped, with TypeScript types

## Installation

```bash
npm install mdmatter
```

## Quick start

**Parse a file's contents.**

```js
import matter from "mdmatter";

const file = matter(`---
title: My first post
date: 2024-01-15
draft: false
---
# My first post

Hello!
`);

file.data;     // { title: "My first post", date: Date(2024-01-15T00:00:00Z), draft: false }
file.content;  // "# My first post\n\nHello!\n"
file.language; // "yaml"
```

Input without front matter is fine: `data` is `{}` and `content` is the whole input.

**Read files from disk** (Node.js).

```js
import { read, readAsync } from "mdmatter/fs";

const post = read("content/hello.md");          // like gray-matter's matter.read
const page = await readAsync("content/about.md"); // without blocking
post.path; // "content/hello.md"
```

**Write front matter.**

```js
matter.stringify("# Hello\n", { title: "Hello", tags: ["a", "b"] });
// ---
// title: Hello
// tags:
//   - a
//   - b
// ---
// # Hello
```

If the content already has front matter, its data is kept and the new data is merged over it. `file.stringify(newData)` does the same for a parsed result.

**TOML and JSON.** Hugo-style files are detected without options.

```js
matter('+++\ntitle = "Hugo post"\n+++\nBody').data;  // { title: "Hugo post" }
matter('{\n  "title": "JSON post"\n}\nBody').data;     // { title: "JSON post" }
matter('---json\n{ "title": "Hinted" }\n---\nBody').data; // { title: "Hinted" }
```

**Excerpts.**

```js
const file = matter("---\ntitle: x\n---\nThe intro.\n<!-- more -->\nThe rest.", {
  excerpt: true,
  excerpt_separator: "<!-- more -->",
});
file.excerpt; // "The intro.\n"
```

**Errors.**

```js
import matter, { MdmatterError } from "mdmatter";

try {
  matter("---\ntitle: Hello: World\n---\n");
} catch (error) {
  if (error instanceof MdmatterError) {
    error.message; // 'unexpected ":" after a value; quote values that contain ": " (line 2, column 13)'
    error.line;    // 2
    error.column;  // 13
  }
}
```

## Switching from gray-matter

Change the import. The call style and the result are the same.

```diff
- import matter from "gray-matter";
+ import matter from "mdmatter";
```

`const matter = require("mdmatter")` works too, as does `matter.stringify`, `matter.test` and `matter.language`. What differs:

- **No JavaScript front matter.** gray-matter runs `---js` blocks with `eval`. mdmatter refuses them with an error. If you trust your files, pass your own engine (see below).
- **`matter.read` moved.** Use `read` from `mdmatter/fs`, so the main entry has no Node imports.
- **Built-in YAML follows YAML 1.2, like js-yaml 4.** gray-matter uses js-yaml 3, which follows YAML 1.1 for some numbers. In mdmatter `0123` is 123 (not 83), and `1_000` and `12:30` stay strings (not 1000 and 750). Everything else in the test corpus reads the same.
- **A block needs a closing delimiter.** Without one, the whole input is content. gray-matter treats the rest of the file as front matter. The closing line must be just the delimiter: `----` or `---x` doesn't close a block.
- **Front matter must be a mapping.** A Markdown file can start with a horizontal rule (`---`) and later have a heading underlined with `---`. If the text between them isn't `key: value` data, mdmatter keeps it as content instead of returning a string as `data`.
- **No cache.** Each call returns new objects. gray-matter returns a cached result for repeated input, and changing its `data` changes it for the next call too.
- **Some extras.** `orig` is the input as you gave it. `matter.test()` checks for a complete block. Hugo TOML and JSON need no options. Errors are `MdmatterError` with `line` and `column`.
- **Not included.** The global `matter.engines` registry (pass `engines` per call instead) and gray-matter's `sections` option.

**Using a full YAML library.** The built-in parser covers the YAML that front matter uses (see [Supported YAML](#supported-yaml)). For anything beyond it, pass a library as an engine:

```js
import matter from "mdmatter";
import yaml from "js-yaml"; // or: import { parse, stringify } from "yaml"

const engines = { yaml: { parse: (text) => yaml.load(text), stringify: (data) => yaml.dump(data) } };
const file = matter(input, { engines });
```

## Safety

mdmatter is built to read files you didn't write: user uploads, pull requests, content from a CMS.

- **Never evaluates code.** `---js` and `---javascript` blocks throw an `MdmatterError` unless you pass your own engine for that language.
- **No prototype pollution.** Keys such as `__proto__`, `constructor` and `prototype` become ordinary keys of plain objects. They never change `Object.prototype` or any object's prototype, in YAML, TOML, JSON, merge keys (`<<`) and inline tables alike.
- **Bounded work.** Parsing takes time in proportion to the input size. Nesting deeper than 100 levels, aliases that would expand past 1,000,000 nodes ("billion laughs") and merge keys that copy more than 100,000 keys all stop with an error. An alias can't point into its own anchor, so data never contains cycles.
- **Never throws for ordinary Markdown.** A file without front matter, or one that starts with a horizontal rule, gives `data: {}`. Only a front matter block that is actually invalid throws, with the line and column.

The tests include prototype pollution attempts, alias and merge-key bombs, 100,000-level nesting, 1 MB lines and 1 MB documents.

## Supported YAML

The built-in parser follows YAML 1.2 and js-yaml 4's default schema. The tests compare it with js-yaml on a corpus of real front matter, on 145 tricky snippets and on thousands of generated documents, and the data is the same.

**Supported**

- Block mappings and sequences, nested to any depth, including `- key: value` items and lists at the same indentation as their key
- Flow collections: `[a, b]` and `{ a: 1, b: [x, y] }`, nested
- Plain, single-quoted (`''` escape) and double-quoted scalars (all YAML escapes, such as `\n`, `\t`, `\x41`, `é`, `\U0001F600`), over several lines too
- Block scalars: `|` and `>` with `-` and `+` chomping and indentation indicators
- Comments, `---` at the start and `...` at the end of a document
- Types: null (`~`, `null`, empty), booleans (`true`, `True`, `TRUE`, and `false` forms), integers (decimal, `0x`, `0o`, `0b`), floats (`1.5`, `1e3`, `.inf`, `.nan`), timestamps (`2024-01-15`, `2024-01-15T10:20:30Z`, `2024-01-15 10:20:30 +05:30`) as `Date`
- Keys that look like numbers, booleans or null become strings, as in js-yaml (`1: a` gives `{ "1": "a" }`)
- Anchors (`&name`), aliases (`*name`) and merge keys (`<<: *base`, `<<: [*a, *b]`)
- Tags `!!str`, `!!int`, `!!float`, `!!bool`, `!!null`, `!!timestamp`, `!!map`, `!!seq`, `!!binary` (a `Uint8Array`) and `!` (keep as text)
- Explicit keys (`? key`) and flow collections as keys, as in js-yaml

**Not supported** (an error, or use a [full YAML engine](#switching-from-gray-matter))

- Custom tags (`!custom`), and `!!set`, `!!omap`, `!!pairs`
- Directives (`%YAML`, `%TAG`) and several documents in one block
- YAML 1.1 values: `yes`/`no`/`on`/`off` are strings, not booleans; `0123` is decimal; `1_000` and `1:20` are strings
- An alias inside its own anchor (a cycle)
- A date used as a key is kept as the text you wrote (js-yaml writes the date's long text form)

## API

| Function | Returns | What it does |
|---|---|---|
| `matter(input, options?)` | `MatterResult` | Splits and parses front matter. `input` is a string or a `Uint8Array` / `Buffer`. Also exported as `parse` |
| `matter.stringify(content, data?, options?)` | `string` | Writes `content` with a front matter block holding `data`. Also exported as `stringify` |
| `matter.test(input, options?)` | `boolean` | True when the input starts with a complete front matter block. Also exported as `hasFrontMatter` |
| `matter.language(input, options?)` | `{ raw, name }` | The language named after the opening delimiter, such as `"json"` in `---json` |
| `parseYaml(text)` | `unknown` | The built-in YAML parser on its own |
| `stringifyYaml(data)` | `string` | The built-in YAML writer on its own |
| `parseToml(text)` / `stringifyToml(data)` | `object` / `string` | The built-in TOML parser and writer |
| `MdmatterError` | class | The error for invalid front matter, with `reason`, `line` and `column` |
| `read(path, options?)` | `MatterResult` | From `mdmatter/fs`: reads a UTF-8 file and parses it, adding `path` |
| `readAsync(path, options?)` | `Promise<MatterResult>` | From `mdmatter/fs`: the same without blocking |

`MatterResult` has these fields:

| Field | What it holds |
|---|---|
| `data` | The parsed front matter, `{}` when there is none |
| `content` | The text after the front matter, or the whole input |
| `excerpt` | The excerpt when the `excerpt` option is used, `""` otherwise |
| `matter` | The raw text between the delimiters |
| `language` | `"yaml"`, `"toml"`, `"json"` or the language named after the delimiter |
| `isEmpty` | True when the block exists but holds only blank lines or comments |
| `empty` | The original input, set only when `isEmpty` is true |
| `orig` | The input as you gave it |
| `path` | The file path, from `read` and `readAsync` |
| `stringify(data?, options?)` | Writes the result back, with `data` merged over it |

TypeScript users can type `data`: `matter<{ title: string }>(input).data.title`.

## Options

| Option | Default | What it does |
|---|---|---|
| `excerpt` | `false` | `true` sets `excerpt` to the content before the separator. A string is used as the separator. A function `(file, options) => void` can set `file.excerpt` itself |
| `excerpt_separator` | the opening delimiter | Separator that ends the excerpt, such as `"<!-- more -->"`. A front matter key `excerpt_separator` works too. `excerptSeparator` is an alias |
| `delimiters` | `"---"` | One string for both delimiters, or `[open, close]`. Setting it turns off Hugo-style `+++` and `{` detection |
| `language` | `"yaml"` | The language when the block doesn't name one: `"yaml"`, `"toml"`, `"json"` or one of your engines. With `+++` delimiters it is `"toml"` |
| `engines` | built-in YAML, TOML and JSON | Your own parsers by language: a function, or `{ parse, stringify }`. They replace the built-in ones and receive the options |

gray-matter's names `lang`, `delims` and `parsers` work too. Other options are passed on to your engines.

## Notes

- **Dates**: as in gray-matter, YAML dates become `Date` objects in UTC. `2024-01-15` is midnight UTC on that day. To keep a date as text, quote it: `date: "2024-01-15"`. In TOML, local dates and date-times are read as UTC, and local times such as `07:32:00` stay strings.
- **Writing YAML**: strings get quotes only when they need them. Strings that other readers might take for a number or a boolean, such as `"yes"`, `"0777"` or `"1_000"`, are quoted too, so Jekyll, Hugo and gray-matter read the same values. Multi-line strings are written as `|` blocks, dates as ISO 8601 text, and keys with `undefined` values are left out. The output always reads back to the same data.
- **Writing TOML**: simple values come first, then `[tables]` and `[[arrays of tables]]`. TOML has no null, so a `null` value throws.
- **Line endings and BOM**: Windows line endings work, and a byte order mark at the start is removed.
- **The block**: front matter must start on the first line. The closing delimiter must be on a line of its own (trailing spaces are fine). For YAML, a `...` line also ends the block, as in Pandoc.
- **Speed**: on 5,000 generated Markdown files (5.6 MB), mdmatter parsed them in 112 ms and gray-matter in 162 ms with its cache off (Node.js 26, one Windows laptop). Writing took 94 ms against 144 ms. Run `node bench/bench.mjs` after `npm run build` to measure on your machine.
- **Runtimes**: Node.js 18 or newer and current browsers. The main entry uses only standard JavaScript and `TextDecoder`, so other modern runtimes such as Deno, Bun and edge workers should work too. `mdmatter/fs` needs Node.js.

## Contributing

**mdmatter is open source and contributions are welcome.** Good places to start:

- **Front matter that parses wrong**: a file where mdmatter's result differs from js-yaml, gray-matter or your site generator, reported in an [issue](https://github.com/ckgiri/mdmatter/issues/new?template=parsed-wrong.yml) with the smallest sample that shows it.
- **Site generator samples**: real front matter from tools you use, for the test corpus.
- **New options**: open an issue first to talk about the idea.

```bash
git clone https://github.com/ckgiri/mdmatter.git
cd mdmatter
npm install
npm test
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers setup, the project layout and the rules that keep mdmatter reliable. Questions and ideas are welcome in [Discussions](https://github.com/ckgiri/mdmatter/discussions), and everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Sponsors

**Free and open source, MIT-licensed.** If this project saves you or your team time, sponsoring is the best way to give back. It funds maintenance, security fixes and new features across all my open-source packages, so they stay reliable, independent and free for everyone.

<p>
  <a href="https://github.com/sponsors/ckgiri"><img src="https://img.shields.io/badge/Sponsor-ckgiri-ea4aaa?logo=githubsponsors&logoColor=white" alt="Sponsor ckgiri on GitHub"></a>
</p>

| Sponsor as | You get |
|---|---|
| **A company** | Your logo here, with a link to your site, and early answers on issues that affect you |
| **An individual** | Your name here, and my thanks |

Thank you to everyone who supports this work. Your logo or name could be the first one here: [become a sponsor](https://github.com/sponsors/ckgiri).

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) © CK Giri
