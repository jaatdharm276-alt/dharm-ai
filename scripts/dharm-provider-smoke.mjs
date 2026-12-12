import assert from "node:assert/strict";
import { executeDharmCode, callDharmExternalConnector, getDharmCapabilityRegistry } from "../lib/dharm-capabilities.mjs";

const python = await executeDharmCode({ language: "python", code: "print(6 * 7)" });
if (python.status !== "executed_in_remote_sandbox" || python.exitCode !== 0) {
  console.error("Wandbox Python diagnostic:", JSON.stringify({ status: python.status, version: python.version, exitCode: python.exitCode, stderr: python.stderr, compileError: python.compileError, compileOutput: python.compileOutput }));
}
assert.equal(python.status, "executed_in_remote_sandbox");
assert.equal(python.exitCode, 0);
assert.match(python.stdout, /42/);
console.log("PASS: Wandbox Python execution returned 42");

const javascript = await executeDharmCode({ language: "javascript", code: "console.log('DHARM_JS_OK')" });
if (javascript.status !== "executed_in_remote_sandbox" || javascript.exitCode !== 0) {
  console.error("Wandbox JavaScript diagnostic:", JSON.stringify({ status: javascript.status, version: javascript.version, exitCode: javascript.exitCode, stderr: javascript.stderr, compileError: javascript.compileError, compileOutput: javascript.compileOutput }));
}
assert.equal(javascript.status, "executed_in_remote_sandbox");
assert.equal(javascript.exitCode, 0);
assert.match(javascript.stdout, /DHARM_JS_OK/);
console.log("PASS: Wandbox JavaScript execution returned expected output");

const weather = await callDharmExternalConnector({
  connector: "open-meteo",
  path: "/v1/forecast",
  query: { latitude: "26.9124", longitude: "75.7873", current: "temperature_2m" }
});
assert.equal(weather.status, "success");
assert.equal(weather.httpStatus, 200);
assert.equal(typeof weather.data.current?.temperature_2m, "number");
console.log("PASS: Open-Meteo allowlisted external API connector returned live Jaipur temperature");

const registry = getDharmCapabilityRegistry();
assert.equal(registry.external_api_connectors.configuredCount >= 1, true);
console.log("PASS: DHARM capability registry exposes at least one configured external API connector");
