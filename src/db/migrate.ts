import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const url = (process.env.DATABASE_URL ?? "file:./data/app.db").replace(
  /^file:/,
  "",
);
const dir = dirname(url);
if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

const sqlite = new Database(url);
const db = drizzle(sqlite);

migrate(db, { migrationsFolder: "./src/db/migrations" });
console.log("✅ Migrations applied");
sqlite.close();
