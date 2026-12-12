import assert from "node:assert/strict";
import { executeDharmCode, callDharmExternalConnector, getDharmCapabilityRegistry } from "../lib/dharm-capabilities.mjs";

function isTransientProviderFailure(errorOrResult) {
  const status = Number(errorOrResult?.httpStatus || errorOrResult?.statusCode || 0);
  return errorOrResult?.name === "TimeoutError" ||
    errorOrResult?.name === "AbortError" ||
    errorOrResult instanceof TypeError ||
    [408, 425, 429, 500, 502, 503, 504].includes(status);
}

async function runWandboxSmoke(language, code, expectedOutput) {
  let result;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      result = await executeDharmCode({ language, code });
      if (result.status === "unavailable" && isTransientProviderFailure(result) && attempt === 0) {
        console.warn(`Wandbox ${language} smoke test received a transient HTTP response; retrying once.`);
        await new Promise((resolve) => setTimeout(resolve, 900));
        continue;
      }
      break;
    } catch (error) {
      if (!isTransientProviderFailure(error) || attempt === 1) throw error;
      console.warn(`Wandbox ${language} smoke test hit a transient network timeout; retrying once.`);
      await new Promise((resolve) => setTimeout(resolve, 900));
    }
  }

  if (result?.status !== "executed_in_remote_sandbox" || result.exitCode !== 0) {
    console.error(`Wandbox ${language} diagnostic:`, JSON.stringify({
      status: result?.status,
      httpStatus: result?.httpStatus,
      version: result?.version,
      exitCode: result?.exitCode,
      stderr: result?.stderr,
      compileError: result?.compileError,
      error: result?.error,
    }));
  }
  assert.equal(result?.status, "executed_in_remote_sandbox");
  assert.equal(result?.exitCode, 0);
  assert.match(result?.stdout || "", expectedOutput);
  console.log(`PASS: Wandbox ${language} execution returned expected output`);
}

await runWandboxSmoke("python", "print(6 * 7)", /42/);
await runWandboxSmoke("javascript", "console.log('DHARM_JS_OK')", /DHARM_JS_OK/);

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
