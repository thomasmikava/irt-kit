import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
rmSync("dist", { recursive: true, force: true });
execFileSync(process.execPath, [tsc], { stdio: "inherit" });
execFileSync(process.execPath, [tsc, "--module", "commonjs", "--outDir", "dist/cjs"], {
	stdio: "inherit",
});
// Mark both the .js and .d.ts files under this directory as CommonJS.
writeFileSync("dist/cjs/package.json", '{"type":"commonjs"}\n');
