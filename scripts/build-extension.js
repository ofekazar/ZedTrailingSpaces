"use strict";

const { copyFileSync } = require("node:fs");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");

const build = spawnSync("cargo", ["build", "--locked", "--target", "wasm32-wasip2"], {
  stdio: "inherit",
});

if (build.status !== 0) {
  process.exit(build.status ?? 1);
}

copyFileSync(
  join("target", "wasm32-wasip2", "debug", "trailing_space_highlighter.wasm"),
  "extension.wasm",
);

console.log("Updated extension.wasm");
