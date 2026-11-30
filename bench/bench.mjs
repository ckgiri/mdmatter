// Compares mdmatter with gray-matter on a few thousand generated Markdown files.
// Run: npm run build && node bench/bench.mjs
import grayMatter from "gray-matter";
import matter from "../dist/index.js";

const titles = ["Hello world", "Release notes: v2", "It's a trap", "Using YAML", "नमस्ते", "Notes #42"];
const tags = ["js", "node", "yaml", "markdown", "hugo", "astro", "docs"];

function file(i) {
  const t = titles[i % titles.length];
  const kind = i % 4;
  const body = "\n# " + t + "\n\n" + "Some text for the post, with **bold** and `code`.\n\n".repeat(20);
  if (kind === 0) {
    return `---\ntitle: "${t} ${i}"\ndate: 2024-01-${String((i % 28) + 1).padStart(2, "0")}\ndraft: ${i % 2 === 0}\ntags: [${tags.slice(0, (i % 5) + 1).join(", ")}]\n---\n${body}`;
  }
  if (kind === 1) {
    return `---\nlayout: post\ntitle: ${t.replace(/[:#']/g, "")} ${i}\nauthor:\n  name: Author ${i}\n  url: https://example.com/${i}\ncategories:\n  - one\n  - two\nweight: ${i}\nsummary: >\n  A folded summary\n  for post ${i}.\n---\n${body}`;
  }
  if (kind === 2) {
    return `---\nid: doc-${i}\ntitle: Doc ${i}\nsidebar_position: ${i % 10}\nkeywords:\n  - docs\n  - page ${i}\nhero:\n  actions:\n    - theme: brand\n      text: Start\n      link: /guide/${i}\n    - theme: alt\n      text: GitHub\n      link: https://github.com/x/${i}\n---\n${body}`;
  }
  return `# No front matter ${i}\n${body}`;
}

const files = Array.from({ length: 5000 }, (_, i) => file(i));
const bytes = files.reduce((n, f) => n + f.length, 0);

function run(label, fn) {
  for (let i = 0; i < 2; i++) for (const f of files) fn(f); // warm up
  const rounds = 5;
  const times = [];
  for (let r = 0; r < rounds; r++) {
    const start = performance.now();
    for (const f of files) fn(f);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(rounds / 2)];
  console.log(`${label.padEnd(36)} ${median.toFixed(1).padStart(7)} ms   ${Math.round((files.length / median) * 1000).toLocaleString("en-US").padStart(9)} files/s`);
  return median;
}

console.log(`${files.length} files, ${(bytes / 1024 / 1024).toFixed(1)} MB, Node ${process.version}\n`);
// Options turn off gray-matter's cache, which would otherwise skip repeated inputs.
const g = run("gray-matter (cache off)", (f) => grayMatter(f, {}));
const m = run("mdmatter", (f) => matter(f));
console.log(`\nmdmatter / gray-matter time: ${(m / g).toFixed(2)}`);
const g2 = run("gray-matter stringify", (f) => grayMatter.stringify("Body", { title: f.slice(0, 20), tags, n: 1, d: new Date(0) }));
const m2 = run("mdmatter stringify", (f) => matter.stringify("Body", { title: f.slice(0, 20), tags, n: 1, d: new Date(0) }));
console.log(`\nmdmatter / gray-matter stringify time: ${(m2 / g2).toFixed(2)}`);
