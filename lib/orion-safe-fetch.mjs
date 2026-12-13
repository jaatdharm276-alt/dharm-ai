import dns from "node:dns";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import zlib from "node:zlib";

export class SafeFetchError extends Error {
  constructor(code, message) { super(message); this.name = "SafeFetchError"; this.code = code; }
}

const BLOCKED_NETWORKS = new BlockList();
for (const [address, prefix, family] of [
  ["0.0.0.0", 8, "ipv4"], ["10.0.0.0", 8, "ipv4"],
  ["100.64.0.0", 10, "ipv4"], ["127.0.0.0", 8, "ipv4"],
  ["169.254.0.0", 16, "ipv4"], ["172.16.0.0", 12, "ipv4"],
  ["192.0.0.0", 24, "ipv4"], ["192.0.2.0", 24, "ipv4"],
  ["192.88.99.0", 24, "ipv4"], ["192.168.0.0", 16, "ipv4"],
  ["198.18.0.0", 15, "ipv4"], ["198.51.100.0", 24, "ipv4"],
  ["203.0.113.0", 24, "ipv4"], ["224.0.0.0", 4, "ipv4"],
  ["240.0.0.0", 4, "ipv4"],
  ["::", 128, "ipv6"], ["::1", 128, "ipv6"],
  ["64:ff9b::", 96, "ipv6"], ["64:ff9b:1::", 48, "ipv6"],
  ["100::", 64, "ipv6"], ["2001::", 23, "ipv6"],
  ["2001:db8::", 32, "ipv6"], ["2002::", 16, "ipv6"],
  ["3fff::", 20, "ipv6"], ["fc00::", 7, "ipv6"],
  ["fe80::", 10, "ipv6"], ["ff00::", 8, "ipv6"],
]) BLOCKED_NETWORKS.addSubnet(address, prefix, family);

export function isBlockedAddress(ip) {
  const family = isIP(ip);
  if (!family) return true;
  if (family === 6 && ip.toLowerCase().startsWith("::ffff:")) {
    const mapped = ip.slice(7);
    if (isIP(mapped) === 4) return isBlockedAddress(mapped);
    const words = mapped.split(":");
    if (words.length === 2 && words.every((word) => /^[0-9a-f]{1,4}$/i.test(word))) {
      const high = Number.parseInt(words[0], 16);
      const low = Number.parseInt(words[1], 16);
      return isBlockedAddress([high >> 8, high & 255, low >> 8, low & 255].join("."));
    }
    return true;
  }
  return BLOCKED_NETWORKS.check(ip, family === 4 ? "ipv4" : "ipv6");
}
const BLOCKED_SUFFIXES=[".localhost",".local",".localdomain",".internal",".intranet",".lan",".corp",".home",".home.arpa",".test",".example",".invalid",".onion"];
export function validatePublicUrl(value) {
  let url;
  try { url=new URL(String(value??"")); } catch { throw new SafeFetchError("INVALID_URL","URL is invalid."); }
  const host=url.hostname.toLowerCase().replace(/\.+$/,"");
  if (url.protocol!=="https:" || url.username || url.password || url.port || !host.includes(".") || isIP(host) ||
      BLOCKED_SUFFIXES.some(s=>host.endsWith(s))) throw new SafeFetchError("BLOCKED_URL","Only public HTTPS hostnames on the default port are allowed.");
  return url;
}
export function isSameHostFamily(a,b) {
  a=String(a||"").toLowerCase(); b=String(b||"").toLowerCase();
  return !!a&&!!b&&(a===b||a.endsWith("."+b)||b.endsWith("."+a));
}
async function resolvePublic(host, signal) {
  const timer=AbortSignal.timeout(5000);
  const combined=signal?AbortSignal.any([signal,timer]):timer;
  let rows;
  try { rows=await Promise.race([dns.promises.lookup(host,{all:true,verbatim:true}),new Promise((_,reject)=>combined.addEventListener("abort",()=>reject(combined.reason),{once:true}))]); }
  catch (error) { if (signal?.aborted) throw signal.reason || error; throw new SafeFetchError("DNS_FAILED","Public DNS resolution failed."); }
  if (!rows.length || rows.some(x=>isBlockedAddress(x.address))) throw new SafeFetchError("BLOCKED_ADDRESS","Hostname resolves to a private or reserved address.");
  return rows;
}
function requestOnce(url, addresses, {headers,signal,timeoutMs,maxBytes,allowAuthorization=false}) {
  return new Promise((resolve,reject)=>{
    let settled=false; let req; const finish=(fn,v)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener("abort",abort);fn(v);};
    const abort=()=>{req?.destroy();finish(reject,signal.reason||new DOMException("Aborted","AbortError"));};
    const timer=setTimeout(()=>{req?.destroy();finish(reject,new SafeFetchError("TIMEOUT","Page request timed out."));},timeoutMs);
    if(signal?.aborted)return abort(); signal?.addEventListener("abort",abort,{once:true});
    const safeHeaders={}; for(const [k,v] of Object.entries(headers||{})) if(!["host","cookie","proxy-authorization","accept-encoding"].includes(k.toLowerCase()) && (allowAuthorization || k.toLowerCase() !== "authorization")) safeHeaders[k]=String(v);
    safeHeaders["Accept-Encoding"]="gzip, deflate, br";
    req=https.request({protocol:"https:",hostname:url.hostname,port:443,path:url.pathname+url.search,method:"GET",headers:safeHeaders,agent:false,lookup:(_h,opts,cb)=>opts?.all?cb(null,addresses):cb(null,addresses[0].address,addresses[0].family)},res=>{
      if(res.statusCode>=300&&res.statusCode<400&&res.headers.location){res.resume();finish(resolve,{status:res.statusCode,headers:res.headers,location:res.headers.location});return;}
      let stream=res; const enc=String(res.headers["content-encoding"]||"").toLowerCase();
      if(enc==="gzip"||enc==="x-gzip")stream=res.pipe(zlib.createGunzip()); else if(enc==="deflate")stream=res.pipe(zlib.createInflate()); else if(enc==="br")stream=res.pipe(zlib.createBrotliDecompress()); else if(enc&&enc!=="identity"){req.destroy();finish(reject,new SafeFetchError("ENCODING","Unsupported content encoding."));return;}
      const chunks=[];let size=0;stream.on("data",chunk=>{const left=maxBytes-size;if(left<=0)return;const part=chunk.subarray(0,left);chunks.push(part);size+=part.length;if(size>=maxBytes){req.destroy();finish(resolve,{status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks),truncated:true});}});
      stream.on("end",()=>finish(resolve,{status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks),truncated:false}));stream.on("error",e=>finish(reject,e));res.on("error",e=>finish(reject,e));
    });
    req.on("error",e=>finish(reject,e));req.end();
  });
}
export async function safeFetch(rawUrl,{headers={},signal,timeoutMs=12000,maxBytes=350000,maxRedirects=3,redirectPolicy,allowAuthorization=false}={}) {
  if (allowAuthorization && maxRedirects !== 0) throw new SafeFetchError('AUTH_REDIRECT_POLICY','Authorization headers require redirects to be disabled.');
  let current=validatePublicUrl(rawUrl); const origin=current;
  for(let hop=0;hop<=maxRedirects;hop++){
    const rows=await resolvePublic(current.hostname,signal);
    const addresses=rows.map(x=>({address:x.address,family:x.family}));
    const result=await requestOnce(current,addresses,{headers,signal,timeoutMs,maxBytes,allowAuthorization:allowAuthorization && hop===0});
    if(!result.location){const h=new Headers();for(const [k,v] of Object.entries(result.headers||{})){try{h.set(k,Array.isArray(v)?v.join(", "):String(v));}catch{}}return {status:result.status,ok:result.status>=200&&result.status<300,url:current.toString(),headers:h,truncated:!!result.truncated,text:async()=>new TextDecoder().decode(result.body||Buffer.alloc(0))};}
    if(hop===maxRedirects)throw new SafeFetchError("TOO_MANY_REDIRECTS","Redirect limit exceeded.");
    const next=validatePublicUrl(new URL(result.location,current).toString());
    if(redirectPolicy&&!redirectPolicy(origin,next,current))throw new SafeFetchError("REDIRECT_BLOCKED","Redirect leaves the permitted host family.");
    current=next;
  }
  throw new SafeFetchError("TOO_MANY_REDIRECTS","Redirect limit exceeded.");
}
