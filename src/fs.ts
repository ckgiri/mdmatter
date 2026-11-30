// Node.js helpers. Kept apart from the main entry so that "mdmatter" itself
// stays free of Node imports and runs in browsers and edge runtimes.

import { readFileSync } from "node:fs";
import { readFile as readFileAsync } from "node:fs/promises";
import { parse } from "./index.js";
import type { MatterOptions, MatterResult } from "./index.js";

/**
 * Reads a file as UTF-8 and parses its front matter, like gray-matter's
 * `matter.read`. The result also has the file's `path`.
 */
export function read<D extends Record<string, any> = Record<string, any>>(
  path: string,
  options?: MatterOptions,
): MatterResult<D> & { path: string } {
  const file = parse<D>(readFileSync(path, "utf8"), options) as MatterResult<D> & { path: string };
  file.path = path;
  return file;
}

/** The same as `read`, without blocking: returns a Promise. */
export async function readAsync<D extends Record<string, any> = Record<string, any>>(
  path: string,
  options?: MatterOptions,
): Promise<MatterResult<D> & { path: string }> {
  const file = parse<D>(await readFileAsync(path, "utf8"), options) as MatterResult<D> & { path: string };
  file.path = path;
  return file;
}
