import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS_DIR = new URL("../../migrations/", import.meta.url);
const MIGRATIONS = readdirSync(MIGRATIONS_DIR)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => readFileSync(new URL(file, MIGRATIONS_DIR), "utf8"));

function toSqliteValue(value) {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

// upstream: https://developers.cloudflare.com/d1/platform/limits/ - D1 (checked on local workerd) refuses a compound SELECT with more than 5 terms ("too many terms in compound SELECT"), which plain SQLite allows.
const D1_MAX_COMPOUND_TERMS = 5;

function assertCompoundLimit(sql) {
  const depth = [0];
  for (const token of sql.match(/\(|\)|\b(?:UNION|INTERSECT|EXCEPT)\b/gi) || []) {
    if (token === "(") depth.push(0);
    else if (token === ")") depth.length > 1 && depth.pop();
    else if (++depth[depth.length - 1] >= D1_MAX_COMPOUND_TERMS) {
      throw new Error("D1_ERROR: too many terms in compound SELECT: SQLITE_ERROR");
    }
  }
}

class TestD1Statement {
  constructor(db, sql, values = []) {
    this.db = db;
    this.sql = sql;
    this.values = values;
  }

  bind(...values) {
    return new TestD1Statement(this.db, this.sql, values.map(toSqliteValue));
  }

  execute() {
    assertCompoundLimit(this.sql);
    this.db.beforeStatement?.(this.sql, this.values);
    const statement = this.db.sqlite.prepare(this.sql);
    if (statement.columns().length) {
      const results = statement.all(...this.values).map((row) => ({ ...row }));
      return { results, meta: { changes: 0, last_row_id: 0, rows_read: results.length, rows_written: 0 } };
    }
    const { changes, lastInsertRowid } = statement.run(...this.values);
    return {
      results: [],
      meta: {
        changes: Number(changes),
        last_row_id: Number(lastInsertRowid),
        rows_read: 0,
        rows_written: Number(changes)
      }
    };
  }

  async first(column) {
    const row = this.execute().results[0] ?? null;
    if (column === undefined || row === null) return row;
    return row[column] ?? null;
  }

  async all() {
    const { results, meta } = this.execute();
    return { success: true, results, meta };
  }

  async run() {
    const { results, meta } = this.execute();
    return { success: true, results, meta };
  }

  async raw({ columnNames = false } = {}) {
    const { results } = this.execute();
    const rows = results.map((row) => Object.values(row));
    if (!columnNames) return rows;
    return [
      this.db.sqlite
        .prepare(this.sql)
        .columns()
        .map((column) => column.name),
      ...rows
    ];
  }
}

/** @description The schema every migration leaves behind, read once per process: running all the migrations for
 * each test database took about 280ms, and replaying their end state takes about 25ms.
 * @type {{ tables: string, rows: { sql: string, values: import("node:sqlite").SQLInputValue[] }[], rest: string } | null}
 */
let migrated = null;

function migratedSchema() {
  if (migrated) return migrated;
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const migration of MIGRATIONS) sqlite.exec(migration);
  const objects = sqlite
    .prepare(
      "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid"
    )
    .all();
  const tables = objects.filter(({ type }) => type === "table");
  const rows = [];
  for (const { name } of [...tables, { name: "sqlite_sequence" }]) {
    const exists = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(name);
    if (!exists) continue;
    for (const row of sqlite.prepare(`SELECT * FROM "${name}"`).all()) {
      const columns = Object.keys(row);
      rows.push({
        sql: `INSERT INTO "${name}" (${columns.map((column) => `"${column}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
        values: Object.values(row)
      });
    }
  }
  migrated = {
    tables: tables.map(({ sql }) => `${sql};`).join("\n"),
    rows,
    rest: objects
      .filter(({ type }) => type !== "table")
      .map(({ sql }) => `${sql};`)
      .join("\n")
  };
  sqlite.close();
  return migrated;
}

export class TestD1 {
  constructor() {
    const schema = migratedSchema();
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec(schema.tables);
    for (const { sql, values } of schema.rows) this.sqlite.prepare(sql).run(...values);
    this.sqlite.exec(schema.rest);
    // upstream: https://developers.cloudflare.com/d1/sql-api/foreign-keys/ — D1's foreign key enforcement is equivalent to SQLite's PRAGMA foreign_keys = on, so this fake runs it too.
    this.sqlite.exec("PRAGMA foreign_keys = ON");
  }

  prepare(sql) {
    return new TestD1Statement(this, sql);
  }

  async batch(statements) {
    this.sqlite.exec("BEGIN");
    try {
      const results = statements.map((statement) => {
        const { results: rows, meta } = statement.execute();
        return { success: true, results: rows, meta };
      });
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }

  async exec(sql) {
    this.sqlite.exec(sql);
    return { count: 1, duration: 0 };
  }

  rows(sql, ...values) {
    return this.sqlite
      .prepare(sql)
      .all(...values.map(toSqliteValue))
      .map((row) => ({ ...row }));
  }

  seed(table, row) {
    const filled = { ...row };
    for (const column of this.sqlite.prepare(`PRAGMA table_info(${table})`).all()) {
      if (!column.notnull || column.dflt_value !== null || column.pk || filled[column.name] != null) continue;
      if (column.name.endsWith("_at")) filled[column.name] = "2026-01-01T00:00:00.000Z";
      else filled[column.name] = /INT|REAL|NUM/i.test(column.type) ? 0 : "";
    }
    this.insert(table, filled);
  }

  liveTable(table) {
    const db = this;
    const rowids = new WeakMap();
    const liveRow = (row) => {
      const { __rowid, ...values } = row;
      const proxy = new Proxy(values, {
        set(target, key, value) {
          db.sqlite
            .prepare(`UPDATE ${table} SET ${String(key)} = ? WHERE rowid = ?`)
            .run(toSqliteValue(value ?? null), rowids.get(proxy));
          target[key] = value;
          return true;
        }
      });
      rowids.set(proxy, __rowid);
      return proxy;
    };
    const read = () =>
      db.sqlite
        .prepare(`SELECT rowid AS __rowid, * FROM ${table} ORDER BY rowid`)
        .all()
        .map((row) => liveRow({ ...row }));
    return {
      get: () =>
        new Proxy([], {
          get(_, key) {
            if (key === "push") return (...rows) => rows.forEach((row) => db.seed(table, row));
            const rows = read();
            const value = Reflect.get(rows, key);
            return typeof value === "function" ? value.bind(rows) : value;
          }
        }),
      set: (rows) => {
        db.sqlite.exec(`DELETE FROM ${table}`);
        for (const row of rows) db.seed(table, row);
      }
    };
  }

  insert(table, row) {
    const columns = Object.keys(row);
    this.sqlite
      .prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
      .run(...columns.map((column) => toSqliteValue(row[column] ?? null)));
  }
}

export function createTestD1() {
  return new TestD1();
}

export function attachLiveTables(env, db, tables) {
  for (const [name, table] of Object.entries(tables)) {
    const live = db.liveTable(table);
    Object.defineProperty(env, name, { get: live.get, set: live.set, enumerable: false, configurable: true });
  }
  return env;
}

export function deleteRowsBefore(db, table, pattern, when = () => true) {
  db.sqlite.exec("PRAGMA foreign_keys = OFF");
  db.beforeStatement = (sql) => {
    if (!pattern.test(sql) || !when(sql)) return;
    db.beforeStatement = null;
    db.sqlite.exec(`DELETE FROM ${table}`);
  };
}
