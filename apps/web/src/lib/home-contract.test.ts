import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const homeSource = readFileSync(path.join(process.cwd(), "src", "app", "page.tsx"), "utf8");

test("keeps the canonical resource strip static", () => {
  assert.doesNotMatch(homeSource, /\blp-ticker\b/);
  assert.doesNotMatch(homeSource, /Array\.from\(\{ length: 2 \}\)/);
});
