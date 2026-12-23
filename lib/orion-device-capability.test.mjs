import test from "node:test";
import assert from "node:assert/strict";
import { classifyDeviceCapabilities, LOCAL_MODEL_PROFILE } from "./orion-device-capability.mjs";

test("device preflight blocks insecure contexts and missing WebGPU", () => {
  const result = classifyDeviceCapabilities();
  assert.equal(result.eligibleForModelLoad, false);
  assert.ok(result.blockers.some((item) => item.includes("HTTPS")));
  assert.ok(result.blockers.some((item) => item.includes("WebGPU")));
});

test("device preflight accepts a capable secure WebGPU device as eligible only for model loading", () => {
  const result = classifyDeviceCapabilities({
    secureContext: true,
    webGpuAvailable: true,
    adapterAvailable: true,
    deviceAvailable: true,
    deviceMemoryGb: 8,
    maxBufferBytes: 1_073_741_824,
  });
  assert.equal(result.eligibleForModelLoad, true);
  assert.equal(result.profile.id, LOCAL_MODEL_PROFILE.id);
  assert.match(result.note, /real generation/);
});

test("device preflight blocks a reported low-memory device", () => {
  const result = classifyDeviceCapabilities({
    secureContext: true,
    webGpuAvailable: true,
    adapterAvailable: true,
    deviceAvailable: true,
    deviceMemoryGb: 2,
    maxBufferBytes: 1_073_741_824,
  });
  assert.equal(result.eligibleForModelLoad, false);
  assert.ok(result.blockers.some((item) => item.includes("4 GB")));
});

test("unknown memory is not treated as a fabricated measurement", () => {
  const result = classifyDeviceCapabilities({
    secureContext: true,
    webGpuAvailable: true,
    adapterAvailable: true,
    deviceAvailable: true,
    deviceMemoryGb: null,
    maxBufferBytes: 1_073_741_824,
  });
  assert.equal(result.deviceMemoryGb, null);
  assert.equal(result.eligibleForModelLoad, true);
});
