#!/usr/bin/env node
import { appendFile, readFile } from "node:fs/promises";
import { SeoFixKit } from "@seofixkit/sdk";
import { run } from "../cli.js";

process.exitCode = await run(process.argv.slice(2), {
  SeoFixKit,
  env: process.env,
  out: (text) => process.stdout.write(`${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
  readFile: (path) => readFile(path, "utf8"),
  appendFile: (path, text) => appendFile(path, text)
});
