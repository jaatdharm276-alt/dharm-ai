"use client";

import { useEffect, useState } from "react";

const styles = {
  shell: { minHeight: "100vh", background: "#f7f9fc", color: "#172033", fontFamily: "Arial,sans-serif", padding: 20, boxSizing: "border-box" },
  wrap: { maxWidth: 1120, margin: "0 auto" },
  card: { background: "#fff", border: "1px solid #e1e7ef", borderRadius: 16, padding: 16, marginTop: 14 },
  button: { border: "1px solid #d5deea", borderRadius: 10, background: "#fff", padding: "10px 14px", cursor: "pointer", fontWeight: 650 },
  input: { width: "100%", boxSizing: "border-box", border: "1px solid #d5deea", borderRadius: 10, padding: 12, fontSize: 15 },
  muted: { color: "#64748b", fontSize: 13 },
};

export default function OrionWorkspacePage() {
  const [tab, setTab] = useState("browser");
  const [address, setAddress] = useState("https://example.com");
  const [files, setFiles] = useState([]);
  const [notice, setNotice] = useState("Workspace ready.");
  const [busy, setBusy] = useState(false);

  async function loadFiles() {
    setBusy(true);
    try {
      const response = await fetch("/api/workspace/files", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load files.");
      setFiles(data.files || []);
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }

  useEffect(() => { loadFiles(); }, []);

  function openWebsite() {
    let url;
    try { url = new URL(/^https?:\/\//i.test(address) ? address : "https://" + address); }
    catch { setNotice("Enter a valid website address."); return; }
    if (!["http:", "https:"].includes(url.protocol)) { setNotice("Only HTTP and HTTPS websites are supported."); return; }
    window.open(url.toString(), "_blank", "noopener,noreferrer");
    setNotice("Website opened in a separate browser tab. This PWA cannot read or control another site's page.");
  }

  async function upload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    setBusy(true);
    try {
      const response = await fetch("/api/workspace/files", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Upload failed.");
      setNotice("File uploaded to your private workspace.");
      await loadFiles();
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); event.target.value = ""; }
  }

  async function removeFile(pathname) {
    if (!window.confirm("Delete this file from your workspace?")) return;
    setBusy(true);
    try {
      const response = await fetch("/api/workspace/files", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pathname }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Delete failed.");
      setNotice("File deleted.");
      await loadFiles();
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }

  return <main style={styles.shell}><div style={styles.wrap}>
    <header><div style={{fontSize:26,fontWeight:800}}>ORION Workspace</div><div style={styles.muted}>Powered by Dharm AI</div></header>
    <nav style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:18}}>
      <button style={styles.button} onClick={()=>setTab("browser")}>Browser</button>
      <button style={styles.button} onClick={()=>setTab("files")}>Cloud Files</button>
    </nav>
    {tab === "browser" ? <section style={styles.card}>
      <h2>Open a website</h2>
      <form onSubmit={(event)=>{event.preventDefault();openWebsite();}} style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <input style={{...styles.input,flex:"1 1 260px"}} value={address} onChange={(event)=>setAddress(event.target.value)} placeholder="https://example.com" />
        <button style={styles.button} type="submit">Open website</button>
      </form>
      <p style={styles.muted}>Zero-cost safe mode: opens the site in your browser. A normal PWA cannot inspect or automate cross-origin websites. No remote browser or click/type automation is claimed here.</p>
      <p style={styles.muted}>For in-page automation, the next stage must be a user-installed Android browser companion or a native WebView wrapper with explicit permissions.</p>
    </section> : <section style={styles.card}>
      <h2>Private Cloud Files</h2>
      <p style={styles.muted}>Files are isolated to this browser session. Maximum upload size: 10 MB. Allowed: TXT, MD, JSON, CSV, PDF, PNG, JPG, WEBP, DOCX, XLSX.</p>
      <label style={{display:"inline-flex",gap:8,alignItems:"center",...styles.button}}>Upload file<input type="file" onChange={upload} style={{display:"none"}} /></label>
      <button style={{...styles.button,marginLeft:8}} onClick={loadFiles} disabled={busy}>Refresh</button>
      {files.length === 0 ? <p style={styles.muted}>No files uploaded yet.</p> : <ul style={{paddingLeft:20}}>{files.map(file=><li key={file.pathname} style={{padding:"10px 0",borderBottom:"1px solid #edf1f6"}}>
        <strong>{file.pathname.split("/").pop()}</strong> <span style={styles.muted}>({Math.ceil(file.size/1024)} KB)</span>
        <div style={{display:"flex",gap:8,marginTop:8,flexWrap:"wrap"}}>
          <a style={styles.button} href={"/api/workspace/files/download?pathname="+encodeURIComponent(file.pathname)}>Download</a>
          <button style={styles.button} onClick={()=>removeFile(file.pathname)} disabled={busy}>Delete</button>
        </div>
      </li>)}</ul>}
    </section>}
    <p role="status" aria-live="polite" style={styles.muted}>{notice}</p>
  </div></main>;
}
