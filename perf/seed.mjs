import { readFile } from "node:fs/promises";
import pg from "pg";
import { requireLocal } from "./guard.mjs";

const client = new pg.Client({ connectionString: requireLocal("DATABASE_URL", process.env.DATABASE_URL) });
await client.connect();
await client.query(await readFile(new URL("./seed.sql", import.meta.url), "utf8"));
const { rows } = await client.query(
  "SELECT (SELECT count(*) FROM products) AS products, (SELECT count(*) FROM product_variants) AS variants, (SELECT count(*) FROM users) AS users",
);
console.table(rows);
await client.end();
