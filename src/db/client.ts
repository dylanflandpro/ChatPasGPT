import "server-only";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

import { env } from "@/lib/env";
import * as schema from "@/db/schema";

const filename = env.DATABASE_URL.replace(/^file:/, "");
const dir = dirname(filename);
if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

const sqlite = new Database(filename);
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");

export const db = drizzle(sqlite, { schema, casing: "snake_case" });
export { schema };
