import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");

export const version = JSON.parse(
  readFileSync(join(rootDir, "package.json"), "utf8"),
).version;

export const dbPath = join(rootDir, "db", "restaurant.db");
export const serverPath = join(rootDir, "server.js");
