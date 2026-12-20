import { readFile, writeFile } from "node:fs/promises";

const path = "README.md";
const text = await readFile(path, "utf8");
const pattern =
  /<!-- public-badges:start -->[\s\S]*?<!-- public-badges:end -->\s*<!-- public-badges:live\n([\s\S]*?)\n-->/;
if (!pattern.test(text)) {
  if (!text.includes("https://img.shields.io/npm/v/ldiscord-mcp"))
    throw Error("Missing public badge template.");
  console.log("Live badges are already enabled.");
} else {
  await writeFile(path, text.replace(pattern, "$1"));
  console.log("Live badge row enabled. Review the README diff before committing.");
}
