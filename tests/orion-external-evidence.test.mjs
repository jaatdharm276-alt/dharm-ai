import test from "node:test";
import assert from "node:assert/strict";
import { needsExternalEvidenceForMessage } from "../lib/orion-external-evidence.mjs";

test("matches English time-sensitive and evidence-seeking terms at word boundaries", () => {
  for (const message of ["latest AI news", "current price", "today updates", "official statistics", "recent results", "live score", "box office collection"]) {
    assert.equal(needsExternalEvidenceForMessage(message), true, message);
  }
});

test("matches Hindi evidence-seeking terms", () => {
  for (const message of ["आज की खबर", "वर्तमान कीमत", "आधिकारिक आँकड़े", "ताज़ा जानकारी", "बजट"]) {
    assert.equal(needsExternalEvidenceForMessage(message), true, message);
  }
});

test("does not match ordinary conversation or embedded substrings", () => {
  for (const message of ["hello there", "I like current affairs in general", "budgeting is useful"]) {
    assert.equal(needsExternalEvidenceForMessage(message), false, message);
  }
});
