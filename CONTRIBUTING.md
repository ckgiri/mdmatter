# Contributing to mdmatter

Thanks for helping! mdmatter reads and writes front matter with zero dependencies. Every real-world sample, fixed edge case and clearer doc makes it more reliable for everyone using it.

Have a question or an idea? Start a [discussion](https://github.com/ckgiri/mdmatter/discussions).

## Ways to contribute

| You can… | How |
|---|---|
| Report front matter that mdmatter parses wrongly | [Open a "Front matter parsed wrong" issue](https://github.com/ckgiri/mdmatter/issues/new?template=parsed-wrong.yml) with the smallest sample that shows it |
| Report something else that doesn't work as documented | [Open a bug report](https://github.com/ckgiri/mdmatter/issues/new?template=bug-report.yml) |
| Suggest an option or a feature | [Open a feature request](https://github.com/ckgiri/mdmatter/issues/new?template=feature-request.yml) to talk it through first |
| Add samples from a site generator you use | Add them to [test/corpus.ts](test/corpus.ts) |
| Improve the docs | Typos, clearer wording, better examples. Small PRs are welcome without an issue |

New here? Look for issues labelled [good first issue](https://github.com/ckgiri/mdmatter/labels/good%20first%20issue).

## Set up

You need Node.js 18 or later.

```bash
git clone https://github.com/ckgiri/mdmatter.git
cd mdmatter
npm install
npm test           # all tests
npm run typecheck  # TypeScript
npm run build      # builds dist/
node bench/bench.mjs  # speed against gray-matter, after a build
```

## Project layout

| Path | What's in it |
|---|---|
| [src/index.ts](src/index.ts) | The public API and the `matter` function |
| [src/matter.ts](src/matter.ts) | Finding the front matter block, languages, excerpts, `stringify` |
| [src/yaml/parse.ts](src/yaml/parse.ts) | The YAML parser and js-yaml's default schema types |
| [src/yaml/stringify.ts](src/yaml/stringify.ts) | The YAML writer |
| [src/toml.ts](src/toml.ts) | The TOML parser and writer |
| [src/objects.ts](src/objects.ts) | Setting keys without touching prototypes |
| [src/errors.ts](src/errors.ts) | `MdmatterError` |
| [src/fs.ts](src/fs.ts) | `mdmatter/fs`: `read` and `readAsync` for Node.js |
| [src/types.ts](src/types.ts) | Types for options and results |
| [test/](test/) | Tests: the real-world corpus, comparisons with js-yaml, gray-matter and smol-toml, safety and speed |
| [bench/bench.mjs](bench/bench.mjs) | Benchmark against gray-matter |

## Rules that keep mdmatter reliable

1. **Match js-yaml.** For any YAML both accept, `parseYaml` must return the same data as js-yaml 4. If they differ on purpose, the README says so.
2. **Round trip.** What `stringify` writes, `matter` must read back as the same data. js-yaml and gray-matter must read it the same way too.
3. **Never run code from a file.** No `eval`, no `Function`, no dynamic imports. Code languages stay refused unless the user passes an engine.
4. **Never touch a prototype.** Every key is set with the helpers in [src/objects.ts](src/objects.ts). Add a test for any new place that creates objects.
5. **Stay linear.** Each step moves forward through the input. Hostile input must stop with an error, fast; the tests include 1 MB inputs and alias bombs.
6. **Ordinary Markdown never throws.** Only a front matter block that is really invalid throws, with the line and column.
7. **Runs everywhere.** Code in `src/` (except `src/fs.ts`) uses standard JavaScript only, not Node-only APIs like `Buffer` or `fs`.
8. **No escape sequences for invisible characters.** Write them as numeric code points (`String.fromCharCode(0xfeff)`, `code === 0x2028`). Escapes have a way of turning into the real, invisible characters in source files.

## Tests

For every change, add:

- a test for the new behaviour, and a near miss that must be left alone,
- a comparison with js-yaml (for YAML), gray-matter (for the result) or smol-toml (for TOML) where one applies,
- a round-trip test for writer changes.

Run `npm test` and `npm run typecheck` before opening a PR.

## Pull requests

- Keep each PR focused on one thing; several small PRs beat one large one.
- Describe what changed and why, with an example input and output.
- All checks must pass: CI runs the type check, tests and build on Node 18, 20, 22 and 24.
- Don't bump the version or edit the changelog; that happens at release time.

## Releases

A maintainer adds a section for the new version at the top of [CHANGELOG.md](CHANGELOG.md), bumps the version and publishes to npm.

## Code of conduct

Be kind and assume good intent. Everyone taking part agrees to the [Code of Conduct](CODE_OF_CONDUCT.md).
