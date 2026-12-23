import test from "node:test";
import assert from "node:assert/strict";
import { classifyDeviceCapabilities, LOCAL_MODEL_PROFILE } from "./orion-device-capability.mjs";

const capableDevice = {
  secureContext: true,
  webGpuAvailable: true,
  adapterAvailable: true,
  deviceAvailable: true,
  deviceMemoryGb: 8,
  maxBufferBytes: 1_073_741_824,
};

test("preflight blocks insecure contexts and missing WebGPU", () => {
  const result = classifyDeviceCapabilities();
  assert.equal(result.eligibleForRuntimeProbe, false);
  assert.ok(result.blockers.some((item) => item.includes("HTTPS")));
  assert.ok(result.blockers.some((item) => item.includes("WebGPU")));
});

test("preflight permits a fully measured device only to proceed to a runtime probe", () => {
  const result = classifyDeviceCapabilities(capableDevice);
  assert.equal(result.eligibleForRuntimeProbe, true);
  assert.equal(result.profile.id, LOCAL_MODEL_PROFILE.id);
  assert.match(result.note, /does not prove model compatibility/);
});

test("preflight blocks reported low-memory devices", () => {
  const result = classifyDeviceCapabilities({ ...capableDevice, deviceMemoryGb: 2 });
  assert.equal(result.eligibleForRuntimeProbe, false);
  assert.ok(result.blockers.some((item) => item.includes("4 GB")));
});

test("preflight blocks unknown device memory instead of treating it as a pass", () => {
  const result = classifyDeviceCapabilities({ ...capableDevice, deviceMemoryGb: null });
  assert.equal(result.deviceMemoryGb, null);
  assert.equal(result.eligibleForRuntimeProbe, false);
  assert.ok(result.blockers.some((item) => item.includes("memory is unknown")));
});

test("preflight blocks an unknown GPU storage-buffer limit", () => {
  const result = classifyDeviceCapabilities({ ...capableDevice, maxBufferBytes: 0 });
  assert.equal(result.maxBufferBytes, null);
  assert.equal(result.eligibleForRuntimeProbe, false);
  assert.ok(result.blockers.some((item) => item.includes("limit could not be measured")));
});

test("preflight blocks missing adapter and device even when memory measurements exist", () => {
  const result = classifyDeviceCapabilities({
    ...capableDevice,
    adapterAvailable: false,
    deviceAvailable: false,
  });
  assert.equal(result.eligibleForRuntimeProbe, false);
  assert.ok(result.blockers.some((item) => item.includes("adapter")));
  assert.ok(result.blockers.some((item) => item.includes("device could not be created")));
});

test("buffer limit is reported but is not incorrectly compared with total VRAM estimate", () => {
  const result = classifyDeviceCapabilities({ ...capableDevice, maxBufferBytes: 128 * 1024 * 1024 });
  assert.equal(result.eligibleForRuntimeProbe, true);
  assert.equal(result.maxBufferBytes, 128 * 1024 * 1024);
});
