import { afterEach, describe, expect, it } from "vitest";
import matter, { MdmatterError, parseToml, parseYaml } from "../src/index.js";

function clean(): void {
  const proto = Object.prototype as Record<string, unknown>;
  for (const key of ["polluted", "isAdmin", "x"]) delete proto[key];
}

describe("prototype pollution", () => {
  afterEach(clean);

  const attacks = [
    "---\n__proto__:\n  polluted: yes\n---\n",
    "---\n__proto__: {polluted: yes}\n---\n",
    '---\n"__proto__": {isAdmin: true}\n---\n',
    "---\na:\n  __proto__:\n    polluted: yes\n---\n",
    "---\nconstructor:\n  prototype:\n    polluted: yes\n---\n",
    "---\nbase: &b {__proto__: {polluted: yes}}\nm:\n  <<: *b\n---\n",
    "---\n<<: {__proto__: {polluted: yes}}\n---\n",
    "---\nlist: [{__proto__: {polluted: yes}}]\n---\n",
    '---json\n{"__proto__": {"polluted": "yes"}}\n---\n',
    '{"__proto__": {"polluted": "yes"}}\n',
    '+++\n[__proto__]\npolluted = "yes"\n+++\n',
    '+++\n__proto__.polluted = "yes"\n+++\n',
    '+++\na = { __proto__ = { polluted = "yes" } }\n+++\n',
    '+++\n[[__proto__]]\npolluted = "yes"\n+++\n',
    '+++\n"__proto__" = { polluted = "yes" }\n+++\n',
  ];

  for (const attack of attacks) {
    it(JSON.stringify(attack), () => {
      const file = matter(attack);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
      expect(Object.getPrototypeOf(file.data)).toBe(Object.prototype);
      // The key is kept as ordinary data.
      expect(JSON.stringify(file.data)).toMatch(/__proto__|constructor/);
    });
  }

  it("keeps __proto__ as an own property that doesn't change the object's prototype", () => {
    const data = parseYaml("__proto__: {isAdmin: true}") as Record<string, any>;
    expect(Object.prototype.hasOwnProperty.call(data, "__proto__")).toBe(true);
    expect(data.isAdmin).toBeUndefined();
    expect(Object.keys(data)).toEqual(["__proto__"]);
    const toml = parseToml("[__proto__]\nisAdmin = true") as Record<string, any>;
    expect(toml.isAdmin).toBeUndefined();
    expect(Object.keys(toml)).toEqual(["__proto__"]);
  });

  it("returns plain objects that work with spreading and JSON", () => {
    const data = matter("---\nconstructor: x\nprototype: y\ntoString: z\n---\n").data;
    expect({ ...data }).toEqual({ constructor: "x", prototype: "y", toString: "z" });
    expect(JSON.parse(JSON.stringify(data))).toEqual({ constructor: "x", prototype: "y", toString: "z" });
  });
});

function timed(fn: () => void): number {
  const start = performance.now();
  fn();
  return performance.now() - start;
}

function throwsQuickly(input: string, pattern: RegExp, limitMs = 1000): void {
  let error: unknown;
  const ms = timed(() => {
    try {
      matter(input);
    } catch (e) {
      error = e;
    }
  });
  expect(error).toBeInstanceOf(MdmatterError);
  expect((error as Error).message).toMatch(pattern);
  expect(ms).toBeLessThan(limitMs);
}

describe("hostile input finishes fast", () => {
  it("rejects deep flow nesting", () => {
    throwsQuickly("---\na: " + "[".repeat(100_000) + "\n---\n", /nesting/);
    throwsQuickly("---\na: " + "{a: ".repeat(100_000) + "\n---\n", /nesting/);
  });

  it("rejects deep block nesting", () => {
    let yaml = "";
    for (let i = 0; i < 5000; i++) yaml += " ".repeat(i) + "a:\n";
    throwsQuickly("---\n" + yaml + "---\n", /nesting/);
    let list = "";
    for (let i = 0; i < 5000; i++) list += " ".repeat(i * 2) + "-\n";
    throwsQuickly("---\nx:\n" + list.replace(/-\n/g, "- \n") + "---\n", /nesting|indentation/);
  });

  it("rejects deep TOML nesting", () => {
    throwsQuickly("+++\na = " + "[".repeat(100_000) + "\n+++\n", /nesting/);
  });

  it("stops alias bombs (billion laughs)", () => {
    const lines = ['a: &a ["lol","lol","lol","lol","lol","lol","lol","lol","lol"]'];
    const names = "bcdefghij";
    let prev = "a";
    for (const n of names) {
      lines.push(`${n}: &${n} [${Array(9).fill("*" + prev).join(",")}]`);
      prev = n;
    }
    throwsQuickly("---\n" + lines.join("\n") + "\n---\n", /alias/);
  });

  it("stops merge-key bombs", () => {
    const lines = ["a0: &a0 {" + Array.from({ length: 50 }, (_, i) => `k${i}: ${i}`).join(", ") + "}"];
    for (let i = 1; i < 4000; i++) lines.push(`a${i}: {<<: [*a0, *a0]}`);
    throwsQuickly("---\n" + lines.join("\n") + "\n---\n", /merg|alias/);
  });

  it("refuses an alias to a node that contains it", () => {
    throwsQuickly("---\na: &a [*a]\n---\n", /contains it/);
    throwsQuickly("---\na: &a\n  b: *a\n---\n", /contains it/);
  });

  it("handles a 1 MB document of ordinary front matter quickly", () => {
    const lines: string[] = [];
    for (let i = 0, size = 0; size < 1_000_000; i++) {
      const pair = [`key${i}: "value number ${i}, with some text"`, `list${i}: [a, b, ${i}]`];
      lines.push(...pair);
      size += pair[0]!.length + pair[1]!.length + 2;
    }
    const input = "---\n" + lines.join("\n") + "\n---\nBody";
    expect(input.length).toBeGreaterThan(1_000_000);
    let file: ReturnType<typeof matter> | undefined;
    const ms = timed(() => (file = matter(input)));
    expect(Object.keys(file!.data).length).toBe(lines.length);
    expect(ms).toBeLessThan(2000);
  });

  it("handles very long lines and scalars quickly", () => {
    const long = "x".repeat(1_000_000);
    const cases = [
      `---\na: ${long}\n---\n`,
      `---\na: "${long}"\n---\n`,
      `---\na: '${long}'\n---\n`,
      `---\na: |\n  ${long}\n---\n`,
      `---\na: ${"word ".repeat(200_000)}\n---\n`,
      `---\na: [${"1,".repeat(300_000)}1]\n---\n`,
      `---\na: >\n${"  line\n".repeat(150_000)}---\n`,
      `---\na: plain\n${"  continued\n".repeat(100_000)}---\n`,
      `---\n${"# comment\n".repeat(100_000)}a: 1\n---\n`,
      `+++\na = "${long}"\n+++\n`,
      `+++\na = [${"1,".repeat(300_000)}1]\n+++\n`,
    ];
    for (const input of cases) {
      const ms = timed(() => matter(input));
      expect(ms).toBeLessThan(1500);
    }
  });

  it("handles unterminated and malformed input quickly", () => {
    const long = "x".repeat(1_000_000);
    const inputs = [
      `---\na: "${long}\n---\n`,
      `---\na: [${"x, ".repeat(300_000)}\n---\n`,
      `---\n${"a".repeat(1_000_000)}`,
      `---\n${"- ".repeat(300_000)}\n---\n`,
      `${"{".repeat(1_000_000)}`,
      `{"a": "${long}`,
      `---\n${"\n---x".repeat(200_000)}`,
      `${"---\n".repeat(200_000)}`,
      `+++\n${"a.".repeat(200_000)}b = 1\n+++\n`,
      `+++\na = """${long}\n+++\n`,
    ];
    for (const input of inputs) {
      const ms = timed(() => {
        try {
          matter(input);
        } catch (e) {
          expect(e).toBeInstanceOf(MdmatterError);
        }
      });
      expect(ms).toBeLessThan(1500);
    }
  });

  it("handles a large Markdown body without front matter", () => {
    const body = "# Title\n\n" + "Some paragraph text --- with dashes.\n\n---\n\n".repeat(50_000);
    const ms = timed(() => expect(matter(body).content).toBe(body));
    expect(ms).toBeLessThan(500);
  });
});
