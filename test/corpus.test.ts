import { describe, expect, it } from "vitest";
import grayMatter from "gray-matter";
import yaml from "js-yaml";
import { parse as parseTomlReference } from "smol-toml";
import matter, { parseYaml } from "../src/index.js";
import { corpus } from "./corpus.js";

function sample(name: string): string {
  const found = corpus.find((s) => s.name === name);
  if (!found) throw new Error("no sample " + name);
  return found.file;
}

// gray-matter uses js-yaml 3 (YAML 1.1 rules). mdmatter follows js-yaml 4 and YAML 1.2,
// where a leading zero doesn't make a number octal.
const yaml11Differences: Record<string, Record<string, unknown>> = {
  "Quoted strings and escapes": { zip: 1234 },
};

/** Dates as timestamps, so values compare across Date subclasses. */
function normalize(value: unknown): unknown {
  if (value instanceof Date) return value.getTime();
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalize(v)]));
  }
  return value;
}

describe("real-world corpus matches gray-matter", () => {
  for (const { name, file } of corpus.filter((s) => s.compare)) {
    it(name, () => {
      const ours = matter(file);
      // Passing options turns off gray-matter's cache.
      const theirs = grayMatter(file, {}) as ReturnType<typeof grayMatter> & { isEmpty: boolean; language: string };
      expect(ours.data).toEqual({ ...theirs.data, ...yaml11Differences[name] });
      expect(ours.content).toBe(theirs.content);
      expect(ours.isEmpty).toBe(theirs.isEmpty);
      expect(ours.matter).toBe(theirs.matter);
      expect(ours.language).toBe(theirs.language);
    });
  }

  it("matches gray-matter's excerpts on the corpus", () => {
    for (const { file } of corpus.filter((s) => s.compare)) {
      for (const options of [{ excerpt: true }, { excerpt: true, excerpt_separator: "<!-- more -->" }]) {
        expect(matter(file, options).excerpt).toBe(grayMatter(file, options).excerpt);
      }
    }
  });

  it("matches js-yaml 4 on every YAML block in the corpus", () => {
    for (const { file } of corpus.filter((s) => s.compare)) {
      const block = matter(file).matter;
      expect(parseYaml(block) ?? null).toEqual(yaml.load(block) ?? null);
    }
  });
});

describe("other front matter formats", () => {
  it("reads Pandoc-style YAML that ends with ...", () => {
    const file = matter(sample("Pandoc metadata ending with ..."));
    expect(file.data).toEqual({ title: "Pandoc", author: ["A", "B"] });
    expect(file.content).toBe("Content\n");
  });

  it("reads Hugo TOML between +++ lines, like smol-toml", () => {
    const file = matter(sample("Hugo TOML"));
    expect(file.language).toBe("toml");
    expect(file.content).toBe("\nContent of the file goes here.\n");
    const reference = parseTomlReference(file.matter) as Record<string, unknown>;
    expect(normalize(file.data)).toEqual(normalize(reference));
    expect(file.data.date).toEqual(new Date(Date.UTC(2012, 3, 6)));
    expect(file.data.lastmod).toEqual(new Date("2024-01-15T10:20:30Z"));
    expect(file.data.resources).toHaveLength(2);
    expect(file.data.params).toEqual({ author: "Steve Francia", rating: 4.5 });
  });

  it("reads Hugo JSON front matter", () => {
    const file = matter(sample("Hugo JSON"));
    expect(file.language).toBe("json");
    expect(file.data.title).toBe("Spf13 Vim 3.0 Release and New Website");
    expect(file.data.params).toEqual({ nested: { braces: "{ and }" } });
    expect(file.content).toBe("\nContent of the file goes here.\n");
  });

  it("reads JSON and TOML named after the opening delimiter", () => {
    const json = matter(sample("JSON with a language hint"));
    expect(json.language).toBe("json");
    expect(json.data).toEqual({ title: "JSON front matter", count: 3 });
    expect(json.content).toBe("Body\n");
    // gray-matter agrees on JSON.
    expect(json.data).toEqual(grayMatter(sample("JSON with a language hint"), {}).data);

    const toml = matter(sample("TOML with a language hint"));
    expect(toml.language).toBe("toml");
    expect(toml.data).toEqual({ title: "TOML front matter", count: 3 });
  });

  it("leaves MDX that starts with an expression alone", () => {
    const text = sample("MDX starting with an expression");
    const file = matter(text);
    expect(file.data).toEqual({});
    expect(file.content).toBe(text);
    expect(matter.test(text)).toBe(false);
  });
});
