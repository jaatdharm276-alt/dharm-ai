import test from "node:test";
import assert from "node:assert/strict";
import { createOwnerBrowserControl, isValidOwnerBrowserPolicy } from "../lib/orion-owner-control.mjs";
const policy = () => ({ version: 7, enabled: true, killSwitch: false, provider: "cloudflare-browser-run",
  maxBrowserMs: 15000, maxConcurrentSessions: 2, maxSpendMinor: 0, currency: "INR",
  approvalExpiresAt: Date.now() + 60000 });
const deps = overrides => ({ authenticateOwner: async () => ({ isOwner: true, subject: "owner-1" }),
  loadPolicy: async () => policy(), savePolicyAtomically: async () => ({ saved: true }),
  terminateActiveSessions: async () => ({ completed: true, terminated: 2 }),
  appendAuditEvent: async () => {}, ...overrides });
test("owner policy rejects unbounded, invalid or non-INR settings", () => {
  assert.equal(isValidOwnerBrowserPolicy(policy()), true);
  for (const patch of [{maxConcurrentSessions:0},{maxBrowserMs:15001},{currency:"USD"},{maxSpendMinor:-1}])
    assert.equal(isValidOwnerBrowserPolicy({...policy(),...patch}), false);
});
test("owner control denies when required auth or durable adapters are absent", async () => {
  const c = createOwnerBrowserControl({});
  assert.equal((await c.getStatus({})).reason, "owner_control_dependencies_missing");
  assert.equal((await c.activateKillSwitch({})).reason, "owner_control_dependencies_missing");
});
test("ordinary tenant cannot read or activate owner controls", async () => {
  let writes = 0;
  const c = createOwnerBrowserControl(deps({authenticateOwner:async()=>({isOwner:false,subject:"tenant"}) ,
    savePolicyAtomically:async()=>{writes++;return {saved:true};}}));
  assert.equal((await c.getStatus({})).reason, "owner_only");
  assert.equal((await c.activateKillSwitch({})).reason, "owner_only");
  assert.equal(writes,0);
});
test("kill switch durably blocks allocation before terminating active sessions", async () => {
  const order=[]; let persisted;
  const c=createOwnerBrowserControl(deps({
    savePolicyAtomically:async p=>{order.push("persist");persisted=p;return {saved:true};},
    terminateActiveSessions:async()=>{order.push("terminate");return {completed:true,terminated:3};},
    appendAuditEvent:async e=>{order.push("audit");assert.equal(e.type,"browser.kill_switch.activated");},
  }));
  const result=await c.activateKillSwitch({},"security incident");
  assert.deepEqual(order,["persist","terminate","audit"]);
  assert.equal(persisted.enabled,false); assert.equal(persisted.killSwitch,true);
  assert.deepEqual(result,{ok:true,killSwitch:true,allocationBlocked:true,terminationCompleted:true,terminatedSessions:3});
});
test("failed termination or audit never undoes a persisted emergency stop", async () => {
  let persisted;
  const c=createOwnerBrowserControl(deps({savePolicyAtomically:async p=>{persisted=p;return {saved:true};},
    terminateActiveSessions:async()=>{throw Error("offline");},appendAuditEvent:async()=>{throw Error("offline");}}));
  const result=await c.activateKillSwitch({});
  assert.equal(persisted.killSwitch,true); assert.equal(result.allocationBlocked,true);
  assert.equal(result.terminationCompleted,false);
});
test("failed durable write never reports kill switch success or attempts termination", async () => {
  let terminated=false;
  const c=createOwnerBrowserControl(deps({savePolicyAtomically:async()=>{throw Error("db offline");},
    terminateActiveSessions:async()=>{terminated=true;return {completed:true,terminated:1};}}));
  assert.equal((await c.activateKillSwitch({})).reason,"kill_switch_persistence_failed");
  assert.equal(terminated,false);
});
