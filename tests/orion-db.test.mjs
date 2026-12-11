import test from "node:test";
import assert from "node:assert/strict";
import { getDatabaseSslMode } from "../lib/orion-db.mjs";

test("production PostgreSQL defaults to required TLS when DATABASE_SSL is omitted", () => {
  assert.equal(getDatabaseSslMode({ NODE_ENV: "production" }), "require");
});

test("production PostgreSQL permits an explicit require override", () => {
  assert.equal(getDatabaseSslMode({ NODE_ENV: "production", DATABASE_SSL: "require" }), "require");
});

test("production PostgreSQL does not permit an explicit TLS disable", () => {
  assert.throws(
    () => getDatabaseSslMode({ NODE_ENV: "production", DATABASE_SSL: "disable" }),
    /Production PostgreSQL connections must enable TLS/
  );
});

test("local development keeps the explicit SSL setting optional", () => {
  assert.equal(getDatabaseSslMode({ NODE_ENV: "development" }), "");
  assert.equal(getDatabaseSslMode({ NODE_ENV: "development", DATABASE_SSL: "disable" }), "disable");
});
