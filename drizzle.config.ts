import { defineConfig } from "drizzle-kit";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });
dotenv.config();

const url = (process.env.DATABASE_URL ?? "file:./data/app.db").replace(
  /^file:/,
  "",
);

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
  dialect: "sqlite",
  dbCredentials: { url },
  casing: "snake_case",
});
