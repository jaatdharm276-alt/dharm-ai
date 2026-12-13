import dns from "node:dns";
import https from "node:https";
import { isIP } from "node:net";
import zlib from "node:zlib";

export class SafeFetchError extends Error {
  constructor(code, message) { super(message); this.name = "SafeFetchError"; this.code = code; }
}

function ipv4Number(ip) {
  if (isIP(ip) !== 4) return null;
  return ip.split(".").reduce((n, part) => (n * 256 + Number(part)) >>> 0, 0);
}
const V4_BLOCKED = [
  ["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],
  ["169.254.0.0",16],["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],
  ["192.88.99.0",24],["192.168.0.0",16],["198.18.0.0",15],["198.51.100.0",24],
  ["203.0.113.0",24],["224.0.0.0",4],["240.0.0.0",4],
].map(([base,prefix])=>({base:ipv4Number(base),mask:(0xffffffff << (32-prefix))>>>0}));
export function isBlockedAddress(ip) {
  const family=isIP(ip);
  if (family===4) {
    const n=ipv4Number(ip);
    return V4_BLOCKED.some(r=>((n&r.mask)>>>0)===r.base);
  }
  if (family===6) {
    const s=ip.toLowerCase();
    // Only globally routable 2000::/3; exclude protocol, documentation and 6to4 ranges.
    if (!s.startsWith("2") && !s.startsWith("3")) return true;
    const first=parseInt(s.split(":")[0]||"0",16);
    if (first<0x2000 || first>0x3fff) return true;
    if (/^2001:(?:0{0,3}[0-9a-f]{1,2}|0db8):/i.test(s) || /^2002:/i.test(s) || /^3fff:/i.test(s)) return true;
    return false;
  }
  return true;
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
function requestOnce(url, addresses, {headers,signal,timeoutMs,maxBytes}) {
  return new Promise((resolve,reject)=>{
    let settled=false; let req; const finish=(fn,v)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener("abort",abort);fn(v);};
    const abort=()=>{req?.destroy();finish(reject,signal.reason||new DOMException("Aborted","AbortError"));};
    const timer=setTimeout(()=>{req?.destroy();finish(reject,new SafeFetchError("TIMEOUT","Page request timed out."));},timeoutMs);
    if(signal?.aborted)return abort(); signal?.addEventListener("abort",abort,{once:true});
    const safeHeaders={}; for(const [k,v] of Object.entries(headers||{})) if(!["host","cookie","authorization","proxy-authorization","accept-encoding"].includes(k.toLowerCase())) safeHeaders[k]=String(v);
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
export async function safeFetch(rawUrl,{headers={},signal,timeoutMs=12000,maxBytes=350000,maxRedirects=3,redirectPolicy}={}) {
  let current=validatePublicUrl(rawUrl); const origin=current;
  for(let hop=0;hop<=maxRedirects;hop++){
    const rows=await resolvePublic(current.hostname,signal);
    const addresses=rows.map(x=>({address:x.address,family:x.family}));
    const result=await requestOnce(current,addresses,{headers,signal,timeoutMs,maxBytes});
    if(!result.location){const h=new Headers();for(const [k,v] of Object.entries(result.headers||{})){try{h.set(k,Array.isArray(v)?v.join(", "):String(v));}catch{}}return {status:result.status,ok:result.status>=200&&result.status<300,url:current.toString(),headers:h,truncated:!!result.truncated,text:async()=>new TextDecoder().decode(result.body||Buffer.alloc(0))};}
    if(hop===maxRedirects)throw new SafeFetchError("TOO_MANY_REDIRECTS","Redirect limit exceeded.");
    const next=validatePublicUrl(new URL(result.location,current).toString());
    if(redirectPolicy&&!redirectPolicy(origin,next,current))throw new SafeFetchError("REDIRECT_BLOCKED","Redirect leaves the permitted host family.");
    current=next;
  }
  throw new SafeFetchError("TOO_MANY_REDIRECTS","Redirect limit exceeded.");
}
