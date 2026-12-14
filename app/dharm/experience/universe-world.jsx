"use client";

import { useEffect, useRef, useState } from "react";
import "./universe-world.css";

const VERTEX = `
attribute vec3 aPosition;
uniform mat4 uMvp;
uniform float uPointSize;
uniform float uIsPoint;
varying vec3 vNormal;
varying vec3 vPosition;
void main() {
  vPosition = aPosition;
  vNormal = normalize(aPosition);
  gl_Position = uMvp * vec4(aPosition, 1.0);
  gl_PointSize = uPointSize / max(1.0, gl_Position.w);
}`;
const FRAGMENT = `
precision mediump float;
uniform vec3 uColor;
uniform float uGlow;
uniform float uIsPoint;
varying vec3 vNormal;
varying vec3 vPosition;
void main() {
  if (uIsPoint > 0.5) {
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.02, d);
    gl_FragColor = vec4(uColor, a);
  } else {
    vec3 light = normalize(vec3(-0.45, 0.65, 0.8));
    float diffuse = max(dot(normalize(vNormal), light), 0.0);
    float rim = pow(1.0 - abs(dot(normalize(vNormal), vec3(0.0,0.0,1.0))), 2.0);
    gl_FragColor = vec4(uColor * (0.22 + diffuse * 0.88) + uColor * rim * uGlow, 1.0);
  }
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source); gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader); gl.deleteShader(shader);
    throw new Error(message || "WebGL shader compilation failed");
  }
  return shader;
}
function createProgram(gl) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || "WebGL link failed");
  return program;
}
function sphere(radius, latitudes = 24, longitudes = 32) {
  const vertices = [], indices = [];
  for (let y = 0; y <= latitudes; y++) {
    const theta = y * Math.PI / latitudes;
    for (let x = 0; x <= longitudes; x++) {
      const phi = x * Math.PI * 2 / longitudes;
      vertices.push(radius * Math.sin(theta) * Math.cos(phi), radius * Math.cos(theta), radius * Math.sin(theta) * Math.sin(phi));
    }
  }
  for (let y = 0; y < latitudes; y++) for (let x = 0; x < longitudes; x++) {
    const a = y * (longitudes + 1) + x, b = a + longitudes + 1;
    indices.push(a,b,a+1,b,b+1,a+1);
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}
function brainGeometry() {
  const vertices = [], indices = [];
  const latitudes = 36, longitudes = 64;
  for (let y = 0; y <= latitudes; y++) {
    const theta = y * Math.PI / latitudes;
    for (let x = 0; x <= longitudes; x++) {
      const phi = x * Math.PI * 2 / longitudes;
      const nx = Math.sin(theta) * Math.cos(phi);
      const ny = Math.cos(theta);
      const nz = Math.sin(theta) * Math.sin(phi);
      const foldA = Math.sin(phi * 9 + theta * 3) * Math.sin(theta * 7);
      const foldB = Math.sin(phi * 15 - theta * 5) * Math.sin(theta * 11);
      const seam = Math.exp(-Math.pow(nx / 0.075, 2));
      const radius = 1 + foldA * 0.045 + foldB * 0.018 - seam * 0.055;
      const lobe = nx < 0 ? -1 : 1;
      vertices.push(nx * 0.68 * radius + lobe * 0.018, ny * 0.48 * radius, nz * 0.31 * radius);
    }
  }
  for (let y = 0; y < latitudes; y++) for (let x = 0; x < longitudes; x++) {
    const a = y * (longitudes + 1) + x, b = a + longitudes + 1;
    indices.push(a, b, a + 1, b, b + 1, a + 1);
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

function perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
  return new Float32Array([f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)*nf,-1, 0,0,2*far*near*nf,0]);
}
function multiply(a,b) {
  const o = new Float32Array(16);
  for(let c=0;c<4;c++) for(let r=0;r<4;r++) o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];
  return o;
}
function translation(x,y,z) {
  const m=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1]); return m;
}
function scale(x,y,z) { return new Float32Array([x,0,0,0,0,y,0,0,0,0,z,0,0,0,0,1]); }
function rotationY(a) { const c=Math.cos(a),s=Math.sin(a); return new Float32Array([c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]); }
function rotationX(a) { const c=Math.cos(a),s=Math.sin(a); return new Float32Array([1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1]); }

const WORLDS = [
  { id:"core", name:"DHARM AI CORE", detail:"Central intelligence", radius:1.12, orbit:0, speed:0, color:[0.20,0.55,1.0], glow:.9 },
  { id:"agent", name:"AGENT", detail:"Task execution", radius:.31, orbit:2.25, speed:.23, color:[.55,.68,1], glow:.35 },
  { id:"research", name:"RESEARCH", detail:"Web intelligence", radius:.25, orbit:3.35, speed:-.16, color:[.55,.92,1], glow:.35 },
  { id:"workspace", name:"WORKSPACE", detail:"Private files", radius:.29, orbit:4.5, speed:.12, color:[.70,.54,1], glow:.4 },
  { id:"voice", name:"VOICE", detail:"Speech interface", radius:.22, orbit:5.55, speed:-.19, color:[.45,1,.78], glow:.4 },
];

export default function UniverseWorld() {
  const canvasRef=useRef(null), drag=useRef({active:false,x:0,y:0}), view=useRef({yaw:.35,pitch:.34,distance:10});
  const [selected,setSelected]=useState("core"), [webgl,setWebgl]=useState(true);
  useEffect(()=>{
    const canvas=canvasRef.current; if(!canvas) return;
    let gl, program, raf=0, disposed=false, buffers=[], objects=[], stars=null, start=performance.now();
    try { gl=canvas.getContext("webgl",{alpha:true,antialias:true,powerPreference:"low-power"}); if(!gl) throw new Error("WebGL unavailable");
      program=createProgram(gl); gl.useProgram(program);
      const aPosition=gl.getAttribLocation(program,"aPosition"), uMvp=gl.getUniformLocation(program,"uMvp"), uColor=gl.getUniformLocation(program,"uColor"), uGlow=gl.getUniformLocation(program,"uGlow"), uPointSize=gl.getUniformLocation(program,"uPointSize"), uIsPoint=gl.getUniformLocation(program,"uIsPoint");
      const createMesh=(data,mode)=>{const vb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,data.vertices,gl.STATIC_DRAW);buffers.push(vb);let ib=null;if(data.indices){ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,data.indices,gl.STATIC_DRAW);buffers.push(ib);}return {vb,ib,count:data.indices?.length||data.vertices.length/3,mode};};
      const unit=sphere(1,28,36);
      const brainMesh=createMesh(brainGeometry(),gl.TRIANGLES);
      objects=WORLDS.map(item=>({...item,mesh:createMesh(unit,gl.TRIANGLES)}));
      const starData=new Float32Array(1600*3);
      for(let i=0;i<1600;i++){const r=18+Math.random()*42, a=Math.random()*Math.PI*2, z=(Math.random()-.5)*34;starData[i*3]=Math.cos(a)*r;starData[i*3+1]=Math.sin(a)*r;starData[i*3+2]=z;}
      stars=createMesh({vertices:starData},gl.POINTS);
      gl.enable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      const drawMesh=(mesh,mvp,color,glow,pointSize=2)=>{gl.bindBuffer(gl.ARRAY_BUFFER,mesh.vb);gl.enableVertexAttribArray(aPosition);gl.vertexAttribPointer(aPosition,3,gl.FLOAT,false,0,0);if(mesh.ib)gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,mesh.ib);gl.uniformMatrix4fv(uMvp,false,mvp);gl.uniform3fv(uColor,color);gl.uniform1f(uGlow,glow);gl.uniform1f(uPointSize,pointSize);gl.uniform1f(uIsPoint,mesh.mode===gl.POINTS?1:0);if(mesh.ib) gl.drawElements(mesh.mode,mesh.count,gl.UNSIGNED_SHORT,0); else gl.drawArrays(mesh.mode,0,mesh.count);};
      const resize=()=>{const rect=canvas.getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,1.5);canvas.width=Math.max(1,Math.floor(rect.width*dpr));canvas.height=Math.max(1,Math.floor(rect.height*dpr));gl.viewport(0,0,canvas.width,canvas.height);};
      const observer=new ResizeObserver(resize);observer.observe(canvas);resize();
      const render=now=>{
        if(disposed)return;
        const v=view.current, aspect=canvas.width/Math.max(1,canvas.height), proj=perspective(Math.PI/3,aspect,.1,120);
        const elapsed=(now-start)/1000, camera=multiply(rotationX(v.pitch),rotationY(v.yaw));
        const viewMatrix=multiply(translation(0,0,-v.distance),camera), vp=multiply(proj,viewMatrix);
        gl.clearColor(.015,.025,.065,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        drawMesh(stars,vp,[.62,.77,1],0,3.2);
        for(const item of objects){
          const angle=elapsed*item.speed+(item.orbit||0), x=item.orbit?Math.cos(angle)*item.orbit:0, z=item.orbit?Math.sin(angle)*item.orbit:0;
          const model=multiply(translation(x,0,z),multiply(rotationY(elapsed*.22),scale(item.radius,item.radius,item.radius)));
          drawMesh(item.mesh,multiply(vp,model),item.color,item.glow);
        }
        const brainModel=multiply(translation(0,0,1.08),multiply(rotationY(elapsed*.12),scale(1,1,1)));
        drawMesh(brainMesh,multiply(vp,brainModel),[1.0,.43,.55],.72);
        raf=requestAnimationFrame(render);
      };
      raf=requestAnimationFrame(render);
      const onDown=e=>{drag.current={active:true,x:e.clientX,y:e.clientY};canvas.setPointerCapture?.(e.pointerId);};
      const onMove=e=>{if(!drag.current.active)return;const dx=e.clientX-drag.current.x,dy=e.clientY-drag.current.y;drag.current.x=e.clientX;drag.current.y=e.clientY;view.current.yaw+=dx*.006;view.current.pitch=Math.max(-1.1,Math.min(1.1,view.current.pitch+dy*.006));};
      const onUp=()=>{drag.current.active=false;};
      const onWheel=e=>{e.preventDefault();view.current.distance=Math.max(5,Math.min(24,view.current.distance+e.deltaY*.012));};
      canvas.addEventListener("pointerdown",onDown);canvas.addEventListener("pointermove",onMove);canvas.addEventListener("pointerup",onUp);canvas.addEventListener("pointercancel",onUp);canvas.addEventListener("wheel",onWheel,{passive:false});
      canvas.__cleanup=()=>{observer.disconnect();canvas.removeEventListener("pointerdown",onDown);canvas.removeEventListener("pointermove",onMove);canvas.removeEventListener("pointerup",onUp);canvas.removeEventListener("pointercancel",onUp);canvas.removeEventListener("wheel",onWheel);};
      setWebgl(true);
    } catch(error){setWebgl(false);}
    return ()=>{disposed=true;cancelAnimationFrame(raf);canvas.__cleanup?.();if(gl){buffers.forEach(b=>gl.deleteBuffer(b));if(program)gl.deleteProgram(program);gl.getExtension("WEBGL_lose_context")?.loseContext();}};
  },[]);
  const chosen=WORLDS.find(x=>x.id===selected)||WORLDS[0];
  return <section className="universe-world" aria-label="Interactive DHARM AI three-dimensional universe">
    <div className="uw-head"><div><span>LIVE SPATIAL ENVIRONMENT · WEBGL</span><h2>Enter the DHARM Universe</h2><p>Drag to rotate · Pinch or scroll to zoom · Select a system</p></div><b>{webgl?"● 3D ENGINE ACTIVE":"3D GRAPHICS UNAVAILABLE"}</b></div>
    <div className="uw-stage"><canvas ref={canvasRef} aria-label="Interactive 3D galaxy with orbiting DHARM AI systems" />
      <div className="uw-overlay"><span>DHARM GALACTIC NETWORK</span><strong>01 CORE · 04 SYSTEMS</strong></div>
      <div className="uw-system-list">{WORLDS.map(item=><button key={item.id} className={selected===item.id?"active":""} onClick={()=>setSelected(item.id)}><i style={{background:`rgb(${item.color.map(c=>Math.round(c*255)).join(",")})`}}/><span>{item.name}<small>{item.detail}</small></span></button>)}</div>
    </div>
    <div className="uw-detail"><div><span>SELECTED SYSTEM</span><h3>{chosen.name}</h3><p>{chosen.detail} · DHARM AI universe node</p></div><a href={chosen.id==="workspace"?"/dharm/workspace":chosen.id==="core"?"/dharm/": "#agent-console"}>{chosen.id==="workspace"?"OPEN WORKSPACE":chosen.id==="core"?"OPEN CHAT":"OPEN AGENT"} ↗</a></div>
    {!webgl&&<p className="uw-fallback">Your browser does not support WebGL. The rest of DHARM AI remains available.</p>}
  </section>;
}
