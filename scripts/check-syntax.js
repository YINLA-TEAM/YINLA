const { execFileSync } = require("node:child_process");
const files = execFileSync("git", ["ls-files", "-z", "--", "*.js"], { encoding: "utf8" })
  .split("\0").filter(Boolean);
if (!files.length) throw new Error("No JavaScript inputs");
for (const file of files) execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
console.log(`Checked ${files.length} JavaScript files`);
