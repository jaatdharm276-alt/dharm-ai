export const LOCAL_MODEL_PROFILE = Object.freeze({
  id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
  estimatedVramMb: 944.62,
  contextWindow: 4096,
  runtime: "WebLLM/WebGPU",
});

export function classifyDeviceCapabilities({
  secureContext = false,
  webGpuAvailable = false,
  adapterAvailable = false,
  deviceAvailable = false,
  deviceMemoryGb = null,
  maxBufferBytes = 0,
} = {}) {
  const blockers = [];
  if (!secureContext) blockers.push("Secure context (HTTPS) is required.");
  if (!webGpuAvailable) blockers.push("WebGPU is unavailable in this browser.");
  if (!adapterAvailable) blockers.push("No WebGPU adapter was granted by the browser.");
  if (!deviceAvailable) blockers.push("A WebGPU device could not be created.");
  if (maxBufferBytes > 0 && maxBufferBytes < 256 * 1024 * 1024) {
    blockers.push("The GPU storage-buffer limit is too small for a practical model runtime.");
  }
  const memoryKnown = Number.isFinite(deviceMemoryGb) && deviceMemoryGb > 0;
  if (memoryKnown && deviceMemoryGb < 4) {
    blockers.push("Reported device memory is below the conservative 4 GB minimum.");
  }
  return Object.freeze({
    eligibleForModelLoad: blockers.length === 0,
    blockers,
    deviceMemoryGb: memoryKnown ? deviceMemoryGb : null,
    maxBufferBytes: Number.isFinite(maxBufferBytes) ? maxBufferBytes : 0,
    profile: LOCAL_MODEL_PROFILE,
    note: "Eligibility is only a preflight signal. A successful model load and real generation are required for a PASS.",
  });
}
