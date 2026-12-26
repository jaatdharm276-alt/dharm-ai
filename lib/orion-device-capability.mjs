export const LOCAL_MODEL_PROFILE = Object.freeze({
  id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
  estimatedVramMb: 944.62,
  contextWindow: 4096,
  runtime: "WebLLM/WebGPU",
});

const MIN_REPORTED_DEVICE_MEMORY_GB = 4;

export function classifyDeviceCapabilities({
  secureContext = false,
  webGpuAvailable = false,
  adapterAvailable = false,
  deviceAvailable = false,
  deviceMemoryGb = null,
  maxBufferBytes = null,
} = {}) {
  const blockers = [];
  const memoryKnown = Number.isFinite(deviceMemoryGb) && deviceMemoryGb > 0;
  const bufferLimitKnown = Number.isFinite(maxBufferBytes) && maxBufferBytes > 0;

  if (!secureContext) blockers.push("Secure context (HTTPS) is required.");
  if (!webGpuAvailable) blockers.push("WebGPU is unavailable in this browser.");
  if (!adapterAvailable) blockers.push("No WebGPU adapter was granted by the browser.");
  if (!deviceAvailable) blockers.push("A WebGPU device could not be created.");

  // Unknown measurements must not be interpreted as passing measurements.
  if (!memoryKnown) {
    blockers.push("Device memory is unknown; this browser does not expose a usable memory estimate.");
  } else if (deviceMemoryGb < MIN_REPORTED_DEVICE_MEMORY_GB) {
    blockers.push(`Reported device memory is below the conservative ${MIN_REPORTED_DEVICE_MEMORY_GB} GB minimum.`);
  }

  if (!bufferLimitKnown) {
    blockers.push("The GPU storage-buffer limit could not be measured.");
  }

  return Object.freeze({
    eligibleForRuntimeProbe: blockers.length === 0,
    blockers,
    deviceMemoryGb: memoryKnown ? deviceMemoryGb : null,
    maxBufferBytes: bufferLimitKnown ? maxBufferBytes : null,
    profile: LOCAL_MODEL_PROFILE,
    note: "This is only a conservative preflight. It does not prove model compatibility. A real model load and repeated generation test are mandatory.",
  });
}
