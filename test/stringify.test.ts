import { describe, expect, it } from "vitest";
import grayMatter from "gray-matter";
import matter, { stringify } from "../src/index.js";
import { randomData, rng } from "./helpers.js";

describe("matter.stringify", () => {
  it("writes a YAML block before the content, like gray-matter", () => {
    const data = { title: "Hello", tags: ["a", "b"], date: new Date("2024-01-15T00:00:00Z"), nested: { a: 1 } };
    const out = matter.stringify("Body text\n", data);
    expect(out).toBe(
      "---\ntitle: Hello\ntags:\n  - a\n  - b\ndate: 2024-01-15T00:00:00.000Z\nnested:\n  a: 1\n---\nBody text\n",
    );
    expect(out).toBe(grayMatter.stringify("Body text\n", data));
  });

  it("adds a line break after the content, as gray-matter does", () => {
    expect(stringify("Body", { a: 1 })).toBe("---\na: 1\n---\nBody\n");
    expect(stringify("", { a: 1 })).toBe(grayMatter.stringify("", { a: 1 }));
  });

  it("writes no block for empty data", () => {
    expect(stringify("Body\n", {})).toBe("Body\n");
    expect(stringify("Body\n", {})).toBe(grayMatter.stringify("Body\n", {}));
  });

  it("merges new data over existing front matter", () => {
    const out = stringify("---\ntitle: Old\ndraft: true\n---\nBody\n", { title: "New" });
    expect(out).toBe("---\ntitle: New\ndraft: true\n---\nBody\n");
    expect(stringify("---\na: 1\n---\nBody\n")).toBe("---\na: 1\n---\nBody\n");
  });

  it("accepts a result object, and result.stringify() works", () => {
    const file = matter("---\ntitle: Old\n---\nBody\n");
    expect(stringify(file, { extra: 1 })).toBe("---\ntitle: Old\nextra: 1\n---\nBody\n");
    expect(file.stringify({ title: "New" })).toBe("---\ntitle: New\n---\nBody\n");
    expect(file.stringify()).toBe("---\ntitle: Old\n---\nBody\n");
  });

  it("writes TOML between +++ and JSON like gray-matter", () => {
    expect(stringify("Body", { title: "x", n: 1 }, { language: "toml" })).toBe('+++\ntitle = "x"\nn = 1\n+++\nBody\n');
    expect(stringify("Body", { a: [1] }, { language: "json" })).toBe(grayMatter.stringify("Body", { a: [1] }, { language: "json" }));
    const toml = matter('+++\ntitle = "x"\n+++\nBody\n');
    expect(toml.stringify({ n: 2 })).toBe('+++\ntitle = "x"\nn = 2\n+++\nBody\n');
  });

  it("uses custom delimiters", () => {
    expect(stringify("Body", { a: 1 }, { delimiters: ["<!--", "-->"] })).toBe("<!--\na: 1\n-->\nBody\n");
  });

  it("re-adds an excerpt that isn't in the content", () => {
    const file = { content: "Rest", data: { a: 1 }, excerpt: "Intro" };
    expect(stringify(file)).toBe(grayMatter.stringify(file as never, undefined as never));
  });

  it("throws for an engine without stringify", () => {
    expect(() => stringify("x", { a: 1 }, { language: "csv", engines: { csv: () => ({}) } })).toThrow(/no stringify/);
  });

  it("round trips random data through stringify and matter, and gray-matter reads it the same", () => {
    const r = rng(7);
    for (let i = 0; i < 1000; i++) {
      const data = randomData(r);
      const content = "# Title\n\n---\n\nText\n";
      const out = stringify(content, data);
      const back = matter(out);
      expect({ out, data: back.data }).toStrictEqual({ out, data });
      expect(back.content).toBe(content);
      // gray-matter (js-yaml 3) reads the same data.
      expect({ out, data: grayMatter(out, {}).data }).toEqual({ out, data });
    }
  });

  it("round trips TOML data", () => {
    const data = { title: "T", date: new Date("2024-01-15T00:00:00Z"), tags: ["a"], params: { x: 1 }, list: [{ a: 1 }, { a: 2 }] };
    expect(matter(stringify("Body", data, { language: "toml" })).data).toEqual(data);
  });
});
