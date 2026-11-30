import { describe, expect, it } from "vitest";
import grayMatter from "gray-matter";
import yaml from "js-yaml";
import matter, { MdmatterError, hasFrontMatter, parse, stringify } from "../src/index.js";

describe("matter()", () => {
  it("returns gray-matter's fields", () => {
    const file = matter("---\ntitle: Hello\n---\nBody\n");
    expect(file).toEqual({
      data: { title: "Hello" },
      content: "Body\n",
      excerpt: "",
      matter: "\ntitle: Hello",
      language: "yaml",
      isEmpty: false,
      orig: "---\ntitle: Hello\n---\nBody\n",
    });
    expect(typeof file.stringify).toBe("function");
    expect(Object.keys(file)).not.toContain("stringify");
  });

  it("is the same function as the named parse export", () => {
    expect(parse("---\na: 1\n---\n").data).toEqual(matter("---\na: 1\n---\n").data);
  });

  it("accepts a Buffer or Uint8Array", () => {
    const bytes = new TextEncoder().encode("---\ntitle: Bytes ✓\n---\nBody");
    expect(matter(bytes).data).toEqual({ title: "Bytes ✓" });
    expect(matter(Buffer.from(bytes)).content).toBe("Body");
    expect(matter(bytes).orig).toBe(bytes);
  });

  it("strips a byte order mark", () => {
    const file = matter(String.fromCharCode(0xfeff) + "---\na: 1\n---\nx");
    expect(file.data).toEqual({ a: 1 });
  });

  it("handles an empty string", () => {
    expect(matter("")).toMatchObject({ data: {}, content: "", isEmpty: false });
  });

  it("returns a new data object each time (no shared cache)", () => {
    const input = "---\ntags: [a]\n---\n";
    const first = matter(input);
    first.data.tags.push("b");
    expect(matter(input).data.tags).toEqual(["a"]);
  });

  it("throws a TypeError for other input types", () => {
    expect(() => matter(42 as unknown as string)).toThrow(TypeError);
  });

  it("marks empty front matter", () => {
    const file = matter("---\n\n# comment only\n---\nBody");
    expect(file.isEmpty).toBe(true);
    expect(file.empty).toBe("---\n\n# comment only\n---\nBody");
    expect(file.data).toEqual({});
    expect(file.content).toBe("Body");
  });
});

describe("finding the block", () => {
  it("needs a closing delimiter; without one the input is all content", () => {
    const text = "---\ntitle: never closed\n\nSome text";
    expect(matter(text)).toMatchObject({ data: {}, content: text });
    expect(hasFrontMatter(text)).toBe(false);
  });

  it("treats a Markdown horizontal rule and setext heading as content", () => {
    // "---" then text then "---" is a thematic break and an h2 in Markdown.
    const text = "---\nThis is a heading\n---\nBody";
    expect(matter(text)).toMatchObject({ data: {}, content: text });
    const list = "---\n- one\n- two\n---\n";
    expect(matter(list)).toMatchObject({ data: {}, content: list });
  });

  it("ignores ---- and longer rules", () => {
    expect(matter("----\na: 1\n----\n").data).toEqual({});
  });

  it("only closes on a line that is just the delimiter", () => {
    const file = matter("---\na: 1\nb: |\n  ---\n---x: 2\n---\nBody");
    expect(file.data).toEqual({ a: 1, b: "---\n", "---x": 2 });
    expect(file.content).toBe("Body");
    // Trailing spaces after the closing delimiter are fine.
    expect(matter("---\na: 1\n---   \nBody").content).toBe("Body");
  });

  it("does not look for front matter later in the file", () => {
    expect(matter("Intro\n---\na: 1\n---\n").data).toEqual({});
  });

  it("keeps --- and code fences in the content", () => {
    const file = matter("---\na: 1\n---\nx\n```\n---\nb: 2\n---\n```\n");
    expect(file.data).toEqual({ a: 1 });
    expect(file.content).toBe("x\n```\n---\nb: 2\n---\n```\n");
  });

  it("handles Windows line endings", () => {
    const file = matter("---\r\ntitle: Win\r\nlist:\r\n  - a\r\n---\r\nBody\r\n");
    expect(file.data).toEqual({ title: "Win", list: ["a"] });
    expect(file.content).toBe("Body\r\n");
  });

  it("supports custom delimiters", () => {
    expect(matter("~~~\na: 1\n~~~\nBody", { delimiters: "~~~" }).data).toEqual({ a: 1 });
    expect(matter("<!--\na: 1\n-->\nBody", { delimiters: ["<!--", "-->"] })).toMatchObject({ data: { a: 1 }, content: "Body" });
    expect(matter(";;;\na: 1\n;;;\n", { delims: ";;;" }).data).toEqual({ a: 1 });
  });

  it("reads TOML when the delimiters are +++", () => {
    expect(matter('+++\na = "b"\n+++\n', { delimiters: "+++" })).toMatchObject({ data: { a: "b" }, language: "toml" });
  });

  it("turns off Hugo-style detection when delimiters are set", () => {
    expect(matter('{"a": 1}\nBody', { delimiters: "---" }).data).toEqual({});
  });

  it("uses the language option", () => {
    expect(matter('---\n{"a": 1}\n---\n', { language: "json" })).toMatchObject({ data: { a: 1 }, language: "json" });
    expect(matter('---\na = 1\n---\n', { lang: "TOML" }).data).toEqual({ a: 1 });
  });

  it("reads a language named after the delimiter, ---yaml included", () => {
    expect(matter("---yaml\na: 1\n---\n")).toMatchObject({ data: { a: 1 }, language: "yaml" });
    expect(matter("--- json\n{\"a\": 1}\n---\n")).toMatchObject({ data: { a: 1 }, language: "json" });
  });

  it("does not treat --- followed by text as a language", () => {
    const text = "--- some words\na: 1\n---\n";
    expect(matter(text).data).toEqual({});
  });

  it("throws for an unknown language", () => {
    expect(() => matter("---coffeelatte\na: 1\n---\n")).toThrow(/no parser for front matter language "coffeelatte"/);
  });

  it("matter.test and hasFrontMatter detect front matter", () => {
    expect(matter.test("---\na: 1\n---\n")).toBe(true);
    expect(hasFrontMatter("+++\na = 1\n+++\n")).toBe(true);
    expect(hasFrontMatter('{\n"a": 1\n}\n')).toBe(true);
    expect(hasFrontMatter("# Title")).toBe(false);
    expect(hasFrontMatter("")).toBe(false);
  });

  it("matter.language reads the language hint", () => {
    expect(matter.language("---json\n{}\n---\n")).toEqual({ raw: "json", name: "json" });
    expect(matter.language("--- yaml \n---\n")).toEqual({ raw: " yaml ", name: "yaml" });
    expect(matter.language("no")).toEqual({ raw: "", name: "" });
    expect(matter.language("---json\n{}\n---\n")).toEqual(grayMatter.language("---json\n{}\n---\n"));
  });
});

describe("errors", () => {
  it("throws MdmatterError with the line and column in the file", () => {
    try {
      matter("---\ntitle: ok\ntags: [a, b\n---\nBody");
      throw new Error("no error");
    } catch (error) {
      expect(error).toBeInstanceOf(MdmatterError);
      const e = error as MdmatterError;
      expect(e.name).toBe("MdmatterError");
      expect(e.line).toBe(4);
      expect(e.message).toMatch(/\(line 4, column 1\)$/);
    }
  });

  it("counts lines from the top of the file for TOML", () => {
    try {
      matter('+++\ntitle = "ok"\ncount = 01\n+++\n');
      throw new Error("no error");
    } catch (error) {
      expect((error as MdmatterError).line).toBe(3);
    }
  });

  it("reports duplicate keys like js-yaml", () => {
    expect(() => matter("---\na: 1\na: 2\n---\n")).toThrow('duplicated mapping key "a" (line 3, column 1)');
  });

  it("throws for invalid JSON after ---json", () => {
    expect(() => matter("---json\n{a: 1}\n---\n")).toThrow(/invalid JSON front matter/);
    expect(() => matter("---json\n[1]\n---\n")).toThrow(/must be an object/);
  });
});

describe("excerpts", () => {
  const text = "---\ntitle: x\n---\nThe excerpt.\n---\nThe rest.";

  it("works like gray-matter", () => {
    for (const options of [
      { excerpt: true },
      { excerpt: true, excerpt_separator: "<!-- more -->" },
      { excerpt: "The rest" },
      {},
    ]) {
      expect(matter(text, options).excerpt).toBe(grayMatter(text, options as never).excerpt);
    }
  });

  it("uses a separator from the options or the data", () => {
    expect(matter("Intro\n<!-- more -->\nRest", { excerpt: true, excerptSeparator: "<!-- more -->" }).excerpt).toBe("Intro\n");
    expect(matter("---\nexcerpt_separator: <!--more-->\n---\nA<!--more-->B").excerpt).toBe("A");
  });

  it("calls an excerpt function", () => {
    const file = matter(text, {
      excerpt: (f) => {
        f.excerpt = f.content.split("\n")[0]!;
      },
    });
    expect(file.excerpt).toBe("The excerpt.");
  });
});

describe("engines", () => {
  it("uses a custom engine, such as a full YAML library", () => {
    const file = matter("---\na: !!set {x, y}\n---\n", { engines: { yaml: (s: string) => yaml.load(s) as object } });
    expect(file.data).toEqual({ a: { x: null, y: null } });
  });

  it("uses a custom engine for a new language", () => {
    const engines = {
      csv: { parse: (s: string) => Object.fromEntries(s.trim().split(",").map((k) => [k, true])), stringify: (d: object) => Object.keys(d).join(",") },
    };
    const file = matter("---csv\na,b\n---\nBody", { engines });
    expect(file.data).toEqual({ a: true, b: true });
    expect(stringify("Body", { c: true }, { language: "csv", engines })).toBe("---\nc\n---\nBody\n");
  });

  it("passes the options to the engine", () => {
    let seen: unknown;
    matter("---\nx\n---\n", { engines: { yaml: { parse: (_s: string, o?: object) => ((seen = o), {}) } }, custom: 1 });
    expect(seen).toMatchObject({ custom: 1 });
  });
});

describe("JavaScript front matter is never evaluated", () => {
  it("refuses ---js and ---javascript", () => {
    for (const hint of ["js", "javascript", "JavaScript"]) {
      expect(() => matter(`---${hint}\n{ title: "x" }\n---\n`)).toThrow(MdmatterError);
      expect(() => matter(`---${hint}\n{ title: "x" }\n---\n`)).toThrow(/does not run/);
    }
    expect(() => matter("---js\n\n---\n")).toThrow(/does not run/);
    expect(() => matter("---\n{ title: 1 }\n---\n", { language: "javascript" })).toThrow(/does not run/);
  });

  it("runs no code from the file", () => {
    const g = globalThis as Record<string, unknown>;
    delete g.mdmatterPwned;
    expect(() => matter('---js\n{ x: (globalThis.mdmatterPwned = true) }\n---\n')).toThrow();
    expect(g.mdmatterPwned).toBeUndefined();
    // gray-matter does evaluate it.
    grayMatter('---js\n{ x: (globalThis.mdmatterPwned = true) }\n---\n', {});
    expect(g.mdmatterPwned).toBe(true);
    delete g.mdmatterPwned;
  });

  it("lets you opt in with your own engine", () => {
    const engines = { js: () => ({ trusted: true }) };
    expect(matter("---js\nanything\n---\n", { engines }).data).toEqual({ trusted: true });
  });
});
