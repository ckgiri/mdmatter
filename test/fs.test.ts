import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import grayMatter from "gray-matter";
import { read, readAsync } from "../src/fs.js";
import { MdmatterError } from "../src/index.js";

const dir = mkdtempSync(join(tmpdir(), "mdmatter-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("mdmatter/fs", () => {
  const post = join(dir, "post.md");
  writeFileSync(post, String.fromCharCode(0xfeff) + "---\ntitle: From disk\ntags: [a]\n---\nBody\n");

  it("read() parses a file and adds its path, like gray-matter's matter.read", () => {
    const file = read(post);
    expect(file.data).toEqual({ title: "From disk", tags: ["a"] });
    expect(file.content).toBe("Body\n");
    expect(file.path).toBe(post);
    const theirs = grayMatter.read(post);
    expect(file.data).toEqual(theirs.data);
    expect(file.content).toBe(theirs.content);
  });

  it("readAsync() does the same without blocking", async () => {
    const file = await readAsync(post, { excerpt: true });
    expect(file.data.title).toBe("From disk");
    expect(file.path).toBe(post);
  });

  it("passes errors on", async () => {
    const bad = join(dir, "bad.md");
    writeFileSync(bad, "---\na: [1\n---\n");
    expect(() => read(bad)).toThrow(MdmatterError);
    await expect(readAsync(bad)).rejects.toBeInstanceOf(MdmatterError);
    expect(() => read(join(dir, "missing.md"))).toThrow(/ENOENT/);
  });
});
