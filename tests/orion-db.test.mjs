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


test("production PostgreSQL allows plaintext only for explicit loopback CI databases", () => {
  assert.equal(getDatabaseSslMode({
    NODE_ENV: "production",
    CI: "true",
    ORION_ALLOW_INSECURE_TEST_DATABASE: "true",
    DATABASE_SSL: "disable",
    DATABASE_URL: "postgres://test@127.0.0.1:5432/test",
  }), "disable");
  for (const host of ["db.example.com", "10.0.0.2", "192.168.1.10"]) {
    assert.throws(() => getDatabaseSslMode({
      NODE_ENV: "production",
      CI: "true",
      ORION_ALLOW_INSECURE_TEST_DATABASE: "true",
      DATABASE_SSL: "disable",
      DATABASE_URL: "postgres://test@" + host + ":5432/test",
    }), /Production PostgreSQL connections must enable TLS/);
  }
  assert.throws(() => getDatabaseSslMode({
    NODE_ENV: "production",
    CI: "false",
    ORION_ALLOW_INSECURE_TEST_DATABASE: "true",
    DATABASE_SSL: "disable",
    DATABASE_URL: "postgres://test@127.0.0.1:5432/test",
  }), /Production PostgreSQL connections must enable TLS/);
});
