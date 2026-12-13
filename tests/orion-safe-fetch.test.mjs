import test from "node:test";
import assert from "node:assert/strict";
import { isBlockedAddress, isSameHostFamily, safeFetch, validatePublicUrl } from "../lib/orion-safe-fetch.mjs";

test("rejects private, loopback, link-local and reserved IPv4 addresses",()=>{
 for(const ip of ["0.0.0.0","10.0.0.1","100.64.0.1","127.0.0.1","169.254.169.254","172.16.0.1","192.168.1.1","198.18.0.1","224.0.0.1","240.0.0.1"]) assert.equal(isBlockedAddress(ip),true,ip);
});
test("allows ordinary public IPv4 addresses",()=>{
 for(const ip of ["1.1.1.1","8.8.8.8","93.184.216.34"]) assert.equal(isBlockedAddress(ip),false,ip);
});
test("blocks non-global and special-purpose IPv6",()=>{
 for(const ip of ["::1","fe80::1","fc00::1","2001:db8::1","2002::1"]) assert.equal(isBlockedAddress(ip),true,ip);
 assert.equal(isBlockedAddress("2606:4700:4700::1111"),false);
});
test("validates only public HTTPS hostnames and default ports",()=>{
 assert.equal(validatePublicUrl("https://example.com/path").hostname,"example.com");
 for(const url of ["http://example.com","https://127.0.0.1","https://localhost","https://example.com:8443","https://user:pass@example.com","https://metadata.google.internal"]) assert.throws(()=>validatePublicUrl(url));
});
test("redirect host-family check does not accept unrelated domains",()=>{
 assert.equal(isSameHostFamily("www.example.com","example.com"),true);
 assert.equal(isSameHostFamily("example.com","evil-example.com"),false);
});

test("blocks additional special-purpose IPv4 and IPv6 ranges", () => {
  for (const ip of ["192.88.99.1", "2001:20::1", "2001:100::1", "64:ff9b::a00:1", "64:ff9b:1::1", "100::1", "2002:7f00:1::1", "::ffff:127.0.0.1", "::ffff:7f00:1"]) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
  assert.equal(isBlockedAddress("2606:4700:4700::1111"), false);
});

test("authorization headers require redirects to be disabled", async () => {
  await assert.rejects(
    () => safeFetch("https://example.com", { headers: { Authorization: "Bearer test" }, allowAuthorization: true, maxRedirects: 1 }),
    (error) => error?.code === "AUTH_REDIRECT_POLICY",
  );
});
