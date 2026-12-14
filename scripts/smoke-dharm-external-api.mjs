import assert from "node:assert/strict";
import { callDharmExternalConnector } from "../lib/dharm-capabilities.mjs";

const geocoding = await callDharmExternalConnector({
  connector: "open-meteo-geocoding",
  path: "/v1/search",
  query: { name: "Jaipur", count: "1", language: "en", format: "json" },
});
assert.equal(geocoding.status, "success", "Open-Meteo geocoding must return success");
assert.equal(geocoding.httpStatus, 200);
assert.match(geocoding.source, /^https:\/\/geocoding-api\.open-meteo\.com\/v1\/search$/);
const place = geocoding.data?.results?.[0];
assert.ok(place && Number.isFinite(place.latitude) && Number.isFinite(place.longitude), "Jaipur coordinates must be present");

const forecast = await callDharmExternalConnector({
  connector: "open-meteo",
  path: "/v1/forecast",
  query: {
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    current: "temperature_2m,weather_code",
    timezone: "Asia/Kolkata",
  },
});
assert.equal(forecast.status, "success", "Open-Meteo forecast must return success");
assert.equal(forecast.httpStatus, 200);
assert.match(forecast.source, /^https:\/\/api\.open-meteo\.com\/v1\/forecast$/);
assert.ok(Number.isFinite(forecast.data?.current?.temperature_2m), "Current temperature must be numeric");
assert.ok(typeof forecast.data?.current?.time === "string", "Forecast timestamp must be present");

await assert.rejects(
  () => callDharmExternalConnector({ connector: "open-meteo", path: "/v1/admin" }),
  /not allowlisted/,
);

console.log(JSON.stringify({
  status: "passed",
  geocoding: { status: geocoding.status, source: geocoding.source, place: place.name, latitude: place.latitude, longitude: place.longitude },
  forecast: { status: forecast.status, source: forecast.source, temperatureC: forecast.data.current.temperature_2m, time: forecast.data.current.time },
  allowlistRejection: "passed",
}, null, 2));
