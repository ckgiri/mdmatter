import { describe, expect, it } from "vitest";
import { parse as smolParse, stringify as smolStringify } from "smol-toml";
import { MdmatterError, parseToml, stringifyToml } from "../src/index.js";

/** Dates as timestamps and local times as text, so values compare with smol-toml's TomlDate. */
function normalize(value: unknown): unknown {
  if (value instanceof Date) {
    const json = JSON.stringify(value);
    if (/^"\d{2}:\d{2}/.test(json)) return json.slice(1, 9);
    return value.getTime();
  }
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalize(v)]));
  return value;
}

const valid: string[] = [
  'title = "Hello"\ncount = 3\ndraft = false',
  'bare_key = 1\nbare-key = 2\n1234 = 3\n"quoted key" = 4\n\'literal key\' = 5',
  'a.b.c = 1\na.b.d = 2\nsite."google.com" = true',
  "int = [+99, 42, 0, -17, 1_000, 5_349_221, 0xDEADBEEF, 0xdead_beef, 0o755, 0b11010110]",
  "flt = [+1.0, 3.1415, -0.01, 5e+22, 1e06, -2E-2, 6.626e-34, 224_617.445_991, inf, +inf, -inf]",
  'str = "I\'m a string. \\"You can quote me\\". Name\\tJos\\u00E9\\nLocation\\tSF."',
  "winpath = 'C:\\Users\\nodejs\\templates'\nregex = '<\\i\\c*\\s*>'",
  'multi = """\nRoses are red\nViolets are blue"""',
  'folded = """\\\n       The quick brown \\\n       fox jumps over \\\n       the lazy dog.\\\n       """',
  "lines = '''\nThe first newline is\ntrimmed in raw strings.\n   All other whitespace\n   is preserved.\n'''",
  'quotes = """Here are two quotation marks: "". Simple enough."""\nmore = """Here are fifteen quotation marks: ""\\"""\\"""\\"""\\"""\\"."""',
  "odt1 = 1979-05-27T07:32:00Z\nodt2 = 1979-05-27T00:32:00-07:00\nodt3 = 1979-05-27T00:32:00.999999-07:00\nodt4 = 1979-05-27 07:32:00Z",
  "ld = 1979-05-27\nldt = 1979-05-27T07:32:00\nlt = 07:32:00",
  'arr = [ 1, 2, 3 ]\nnested = [ [ 1, 2 ], ["a", "b"] ]\nmixed = [ 0.1, "x", true ]\nmultiline = [\n  "a", # comment\n  "b",\n]',
  'point = { x = 1, y = 2 }\nanimal = { type.name = "pug" }\nempty = {}',
  '[table]\nkey = "value"\n\n[table.sub]\nx = 1\n\n[dog."tater.man"]\ntype.name = "pug"',
  '[[products]]\nname = "Hammer"\nsku = 738594937\n\n[[products]]  # empty table\n\n[[products]]\nname = "Nail"\ncolor = "gray"',
  '[[fruits]]\nname = "apple"\n\n[fruits.physical]\ncolor = "red"\n\n[[fruits.varieties]]\nname = "red delicious"\n\n[[fruits]]\nname = "banana"',
  '# Comment\nkey = "value" # trailing\n\n\n[a] # header comment\nb = 1',
  '[x.y.z.w]\n[x]\nkey = 1',
  '[fruit]\napple.color = "red"\napple.taste.sweet = true\n\n[fruit.apple.texture]\nsmooth = true',
];

const invalid: Array<[string, RegExp]> = [
  ["a = 1\na = 2", /duplicate key/],
  ["[t]\n[t]", /defined more than once/],
  ["a = ", /value is expected/],
  ['a = "open', /unterminated string/],
  ["a = 01", /invalid value/],
  ["a = 1__0", /invalid value/],
  ["a = [1, 2", /unterminated array|"," or "\]"/],
  ["a = { b = 1", /inline table/],
  ["a = 1 b = 2", /end of the line/],
  ["a = TRUE", /invalid value/],
  ["a = 2024-13-01", /invalid value/],
  ["a = {x = 1}\na.y = 2", /already a value/],
  ["a = [1]\n[[a]]", /conflicts/],
  ['a = "\\q"', /unknown escape/],
  ["= 1", /key is expected|unexpected/],
];

describe("parseToml matches smol-toml", () => {
  for (const source of valid) {
    it(source.split("\n")[0]!, () => {
      expect(normalize(parseToml(source))).toEqual(normalize(smolParse(source)));
    });
  }
});

describe("parseToml errors", () => {
  for (const [source, message] of invalid) {
    it(JSON.stringify(source), () => {
      expect(() => smolParse(source)).toThrow();
      expect(() => parseToml(source)).toThrow(message);
    });
  }

  it("gives the line and column", () => {
    try {
      parseToml('title = "x"\n\ncount = 01');
      throw new Error("no error");
    } catch (error) {
      expect(error).toBeInstanceOf(MdmatterError);
      expect([(error as MdmatterError).line, (error as MdmatterError).column]).toEqual([3, 9]);
    }
  });
});

describe("parseToml values", () => {
  it("reads dates as Dates, local ones as UTC, and local times as text", () => {
    expect(parseToml("a = 2024-01-15\nb = 2024-01-15T10:20:30\nc = 10:20:30\nd = 2024-01-15T10:20:30+05:30")).toEqual({
      a: new Date("2024-01-15T00:00:00Z"),
      b: new Date("2024-01-15T10:20:30Z"),
      c: "10:20:30",
      d: new Date("2024-01-15T04:50:30Z"),
    });
  });
});

describe("stringifyToml", () => {
  it("writes values, tables and arrays of tables that read back the same", () => {
    const data = {
      title: "Hello \"TOML\"\nline two",
      count: 3,
      ratio: 0.5,
      whole: 2.0,
      big: 1e300,
      draft: false,
      date: new Date("2024-01-15T10:20:30Z"),
      tags: ["a", "b"],
      empty: [],
      point: [{ x: 1 }, 2],
      "odd key": "x",
      params: { author: "Asha", nested: { deep: true } },
      resources: [{ src: "a.jpg" }, { src: "b.pdf", meta: { size: 3 } }],
    };
    const text = stringifyToml(data);
    expect(parseToml(text)).toEqual(data);
    expect(normalize(smolParse(text))).toEqual(normalize(data));
  });

  it("writes the same data as smol-toml reads from its own output", () => {
    const data = { a: 1, b: { c: [1, 2], d: { e: "f" } }, g: [{ h: 1 }, { h: 2 }] };
    expect(parseToml(smolStringify(data))).toEqual(data);
    expect(smolParse(stringifyToml(data))).toEqual(data);
  });

  it("refuses null, which TOML can't hold", () => {
    expect(() => stringifyToml({ a: null })).toThrow(/no null/);
  });
});
