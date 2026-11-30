import { describe, expect, it } from "vitest";
import yaml from "js-yaml";
import { MdmatterError, parseYaml, stringifyYaml } from "../src/index.js";
import { yamlCases } from "./yaml-cases.js";
import { randomData, rng } from "./helpers.js";

function jsYaml(source: string): { value?: unknown; error?: string } {
  try {
    return { value: yaml.load(source) ?? null };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

function ours(source: string): { value?: unknown; error?: string } {
  try {
    return { value: parseYaml(source) ?? null };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

describe("parseYaml matches js-yaml 4", () => {
  it(`gives the same value, or also throws, for ${yamlCases.length} snippets`, () => {
    for (const source of yamlCases) {
      const a = ours(source);
      const b = jsYaml(source);
      expect({ source, threw: a.error !== undefined }).toEqual({ source, threw: b.error !== undefined });
      if (b.error === undefined) expect({ source, value: a.value }).toStrictEqual({ source, value: b.value });
    }
  });

  it("reports errors at the same line and column as js-yaml", () => {
    for (const source of yamlCases) {
      const b = jsYaml(source);
      const match = b.error && /\((\d+):(\d+)\)/.exec(b.error);
      if (!match) continue;
      try {
        parseYaml(source);
      } catch (error) {
        const e = error as MdmatterError;
        expect({ source, line: e.line, column: e.column }).toEqual({ source, line: +match[1]!, column: +match[2]! });
      }
    }
  });

  const dumpStyles: Array<[string, yaml.DumpOptions]> = [
    ["default", {}],
    ["flow at level 1", { flowLevel: 1 }],
    ["all flow", { flowLevel: 0 }],
    ["folded at 20 columns", { lineWidth: 20 }],
    ["double quotes", { quotingType: '"' }],
    ["forced quotes", { forceQuotes: true }],
    ["indent 4", { indent: 4 }],
    ["no array indent", { noArrayIndent: true }],
    ["sorted keys", { sortKeys: true }],
    ["canonical nulls and upper-case booleans", { styles: { "!!null": "canonical", "!!bool": "uppercase" } }],
    ["hex integers", { styles: { "!!int": "hexadecimal" } }],
  ];

  for (const [label, options] of dumpStyles) {
    it(`reads 300 random documents written by js-yaml (${label})`, () => {
      const r = rng(label.length * 7919);
      for (let i = 0; i < 300; i++) {
        const data = randomData(r);
        const source = yaml.dump(data, options);
        // js-yaml sometimes writes flow scalars it can't read back; then both must throw.
        expect({ source, ...ours(source) }.error === undefined).toBe(jsYaml(source).error === undefined);
        const b = jsYaml(source);
        if (b.error === undefined) expect({ source, value: parseYaml(source) }).toStrictEqual({ source, value: b.value });
      }
    });
  }

  it("reads anchors and aliases written by js-yaml for shared objects", () => {
    const shared = { name: "shared", list: [1, 2] };
    const data = { a: shared, b: shared, c: [shared, { d: shared }] };
    const source = yaml.dump(data);
    expect(source).toContain("&ref_0");
    const value = parseYaml(source) as Record<string, any>;
    expect(value).toStrictEqual(yaml.load(source));
    // As in js-yaml, an alias is the same object as its anchor.
    expect(value.b).toBe(value.a);
  });
});

describe("parseYaml types", () => {
  it("reads js-yaml's default schema", () => {
    expect(
      parseYaml(
        [
          "nulls: [~, null, Null, NULL, ]",
          "bools: [true, True, TRUE, false, False, FALSE]",
          "notBools: [yes, no, on, off, tRue]",
          "ints: [0, -12, +3, 0x1F, 0o17, 0b101, 0123]",
          "floats: [1.5, -0.5, .5, 1e3, 6.02e+23, .inf, -.inf]",
          "strings: [1_000, '12', 12:30, 0.1.2]",
        ].join("\n"),
      ),
    ).toEqual({
      nulls: [null, null, null, null],
      bools: [true, true, true, false, false, false],
      notBools: ["yes", "no", "on", "off", "tRue"],
      ints: [0, -12, 3, 31, 15, 5, 123],
      floats: [1.5, -0.5, 0.5, 1000, 6.02e23, Infinity, -Infinity],
      strings: ["1_000", "12", "12:30", "0.1.2"],
    });
    expect(Number.isNaN((parseYaml("a: .nan") as { a: number }).a)).toBe(true);
  });

  it("reads timestamps as Dates, like js-yaml and gray-matter", () => {
    const value = parseYaml(
      "date: 2024-01-15\nutc: 2024-01-15T10:20:30Z\noffset: 2024-01-15 10:20:30 +05:30\nfraction: 2024-01-15T10:20:30.123456Z\nloose: 2024-1-5",
    ) as Record<string, unknown>;
    expect(value.date).toEqual(new Date("2024-01-15T00:00:00.000Z"));
    expect(value.utc).toEqual(new Date("2024-01-15T10:20:30.000Z"));
    expect(value.offset).toEqual(new Date("2024-01-15T04:50:30.000Z"));
    expect(value.fraction).toEqual(new Date("2024-01-15T10:20:30.123Z"));
    expect(value.loose).toBe("2024-1-5");
  });

  it("turns number, boolean and null keys into strings", () => {
    expect(parseYaml("1: a\ntrue: b\nnull: c\n1.50: d\n0x10: e")).toEqual({ "1": "a", true: "b", null: "c", "1.5": "d", "16": "e" });
  });

  it("keeps a date key as written", () => {
    expect(parseYaml("2024-01-01: new year")).toEqual({ "2024-01-01": "new year" });
  });

  it("reads all double-quoted escapes", () => {
    const value = parseYaml(String.raw`a: "\0\a\b\t\n\v\f\r\e\ \"\/\\\N\_\L\P\x41\u00e9\U0001F600"`) as { a: string };
    const codes = [0, 7, 8, 9, 10, 11, 12, 13, 27, 32, 34, 47, 92, 0x85, 0xa0, 0x2028, 0x2029, 0x41, 0xe9];
    expect(value.a).toBe(codes.map((c) => String.fromCharCode(c)).join("") + String.fromCodePoint(0x1f600));
  });

  it("reads block scalars with every chomping and indentation indicator", () => {
    expect(parseYaml("a: |\n  x\n  y\n\nb: 1")).toEqual({ a: "x\ny\n", b: 1 });
    expect(parseYaml("a: |-\n  x\n\n")).toEqual({ a: "x" });
    expect(parseYaml("a: |+\n  x\n\n\nb: 1")).toEqual({ a: "x\n\n\n", b: 1 });
    expect(parseYaml("a: >\n  one\n  two\n\n  three\n")).toEqual({ a: "one two\nthree\n" });
    expect(parseYaml("a: >-\n  one\n    more\n  two")).toEqual({ a: "one\n  more\ntwo" });
    expect(parseYaml("a: |2\n    x\n   y\n")).toEqual({ a: "  x\n y\n" });
  });

  it("reads merge keys, with later keys winning and earlier keys kept", () => {
    const value = parseYaml("base: &b {x: 1, y: 2}\nmore: &m {z: 3}\nd:\n  y: 9\n  <<: [*b, *m]\n  x: 0") as Record<string, unknown>;
    expect(value.d).toEqual({ y: 9, x: 0, z: 3 });
  });

  it("reads !!binary as a Uint8Array", () => {
    expect(parseYaml("a: !!binary aGVsbG8=")).toEqual({ a: new Uint8Array([104, 101, 108, 108, 111]) });
  });

  it("returns null for an empty document", () => {
    expect(parseYaml("")).toBe(null);
    expect(parseYaml("# just a comment\n")).toBe(null);
  });
});

describe("parseYaml errors", () => {
  function error(source: string, lineOffset = 0): MdmatterError {
    try {
      parseYaml(source, { lineOffset });
    } catch (e) {
      expect(e).toBeInstanceOf(MdmatterError);
      return e as MdmatterError;
    }
    throw new Error("expected an error for " + JSON.stringify(source));
  }

  it("gives the line and column", () => {
    const e = error("title: ok\ntags:\n\t- a\n");
    expect(e.reason).toBe("tab characters must not be used in indentation");
    expect([e.line, e.column]).toEqual([3, 1]);
    expect(e.message).toBe("tab characters must not be used in indentation (line 3, column 1)");
  });

  it("adds the line offset", () => {
    expect(error("a: 1\na: 2", 1).line).toBe(3);
  });

  it("explains common mistakes", () => {
    expect(error("title: Hello: World").reason).toMatch(/quote values that contain ": "/);
    expect(error("a: - b").reason).toMatch(/on its own line/);
    expect(error("a: @handle").reason).toMatch(/can't start with "@"/);
    expect(error("a: 1\na: 2").reason).toBe('duplicated mapping key "a"');
    expect(error("k:\n  a: 1\n b: 2").reason).toBe("bad indentation of a mapping entry");
    expect(error('a: "open').reason).toMatch(/within a double quoted scalar/);
    expect(error("a: [1, 2").reason).toMatch(/within a flow collection/);
    expect(error("a: *missing").reason).toBe('unidentified alias "missing"');
    expect(error("a: !custom x").reason).toBe("unknown tag !<!custom>");
    expect(error("a: 1\n---\nb: 2").reason).toMatch(/single YAML document/);
    expect(error("%YAML 1.2\n---\na: 1").reason).toMatch(/directives/);
    expect(error("a: " + String.fromCharCode(1)).reason).toMatch(/non-printable/);
  });
});

describe("stringifyYaml", () => {
  it("writes readable YAML", () => {
    expect(
      stringifyYaml({
        title: "Hello",
        date: new Date("2024-01-15T00:00:00Z"),
        draft: false,
        count: 3,
        tags: ["a", "b"],
        author: { name: "Asha", links: [] },
        items: [{ name: "x", n: 1 }, ["nested"], {}],
        description: "Line one\nLine two\n",
        quoted: ["yes", "12", "a: b", "", "it's", null],
      }),
    ).toBe(
      [
        "title: Hello",
        "date: 2024-01-15T00:00:00.000Z",
        "draft: false",
        "count: 3",
        "tags:",
        "  - a",
        "  - b",
        "author:",
        "  name: Asha",
        "  links: []",
        "items:",
        "  - name: x",
        "    'n': 1",
        "  - - nested",
        "  - {}",
        "description: |",
        "  Line one",
        "  Line two",
        "quoted:",
        "  - 'yes'",
        "  - '12'",
        "  - 'a: b'",
        "  - ''",
        "  - it's",
        "  - null",
        "",
      ].join("\n"),
    );
  });

  it("writes {} for an empty object", () => {
    expect(stringifyYaml({})).toBe("{}\n");
  });

  it("leaves out undefined and function values", () => {
    expect(stringifyYaml({ a: 1, b: undefined, c: () => 1 })).toBe("a: 1\n");
  });

  it("throws for circular data", () => {
    const a: Record<string, unknown> = { x: 1 };
    a.self = a;
    expect(() => stringifyYaml(a)).toThrow(/circular/);
  });

  it("round trips 2,000 random documents through parseYaml and js-yaml", () => {
    const r = rng(42);
    for (let i = 0; i < 2000; i++) {
      const data = randomData(r);
      const text = stringifyYaml(data);
      expect({ text, value: parseYaml(text) }).toStrictEqual({ text, value: data });
      expect({ text, value: yaml.load(text) }).toStrictEqual({ text, value: data });
    }
  });
});
