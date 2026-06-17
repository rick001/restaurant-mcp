import { existsSync } from "node:fs";
import Database from "better-sqlite3";
import { dbPath } from "./paths.js";

const REQUIRED_TABLES = ["menu_items", "orders", "inventory", "tables"];

export function openDatabase() {
  if (!existsSync(dbPath)) {
    console.error(`Database not found at ${dbPath}`);
    console.error("Run: npm run seed");
    process.exit(1);
  }

  const db = new Database(dbPath);

  const existing = new Set(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name),
  );
  const missing = REQUIRED_TABLES.filter((name) => !existing.has(name));
  if (missing.length > 0) {
    console.error(`Database is missing tables: ${missing.join(", ")}`);
    console.error("Run: npm run seed");
    db.close();
    process.exit(1);
  }

  return db;
}
