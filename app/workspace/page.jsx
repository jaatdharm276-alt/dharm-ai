"use client";

import { useEffect, useMemo, useState } from "react";
import { validateWorkspaceBrowserUrl, validateWorkspaceUpload } from "../../lib/orion-workspace-client-policy.mjs";

const DB_NAME = "orion-local-workspace";
const STORE = "files";
function openWorkspaceDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function withStore(mode, action) {
  const db = await openWorkspaceDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    let request;
    try { request = action(store); } catch (error) { reject(error); db.close(); return; }
    tx.oncomplete = () => { resolve(request?.result); db.close(); };
    tx.onerror = () => { reject(tx.error); db.close(); };
    tx.onabort = () => { reject(tx.error); db.close(); };
  });
}
const styles = {
  shell: { minHeight: "100vh", background: "#f7f9fc", color: "#172033", fontFamily: "Arial,sans-serif", padding: "20px", boxSizing: "border-box" },
  wrap: { maxWidth: 1180, margin: "0 auto" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 18 },
  brand: { fontSize: 25, fontWeight: 800, letterSpacing: ".2px" },
  muted: { color: "#64748b", fontSize: 13 },
  tabs: { display: "flex", gap: 8, marginBottom: 14 },
  button: { border: "1px solid #d8e0eb", background: "#fff", color: "#172033", borderRadius: 10, padding: "10px 14px", fontWeight: 650, cursor: "pointer" },
  primary: { background: "#2457d6", color: "#fff", border: "1px solid #2457d6" },
  card: { background: "#fff", border: "1px solid #e1e7ef", borderRadius: 16, padding: 16, boxShadow: "0 4px 18px rgba(20,35,60,.04)" },
  input: { width: "100%", minWidth: 0, border: "1px solid #d7dfeb", borderRadius: 10, padding: "12px", fontSize: 15, boxSizing: "border-box" },
};
export default function OrionWorkspacePage() {
  const [tab, setTab] = useState("browser");
  const [address, setAddress] = useState("https://example.com");
  const [activeUrl, setActiveUrl] = useState("https://example.com");
  const [notice, setNotice] = useState("");
  const [files, setFiles] = useState([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [previewId, setPreviewId] = useState("");
  useEffect(() => { refreshFiles().catch(() => setNotice("Local file storage is unavailable in this browser.")); }, []);
  async function refreshFiles() {
    const rows = await withStore("readonly", store => store.getAll());
    setFiles((rows || []).sort((a,b) => b.createdAt - a.createdAt));
  }
  function navigate(event) {
    event.preventDefault();
    const checked = validateWorkspaceBrowserUrl(address);
    if (!checked.allowed) { setNotice(checked.reason); return; }
    setActiveUrl(checked.url);
    setAddress(checked.url);
    setNotice("Website loaded in a restricted preview. Some websites block embedded viewing.");
  }
  async function upload(event) {
    const selected = Array.from(event.target.files || []);
    event.target.value = "";
    if (!selected.length) return;
    setBusy(true); setNotice("");
    try {
      for (const file of selected) {
        const checked = validateWorkspaceUpload(file);
        if (!checked.allowed) { setNotice(file.name + ": " + checked.reason); continue; }
        const record = { id: crypto.randomUUID(), name: checked.name, type: checked.mime, size: checked.size, blob: file, createdAt: Date.now() };
        await withStore("readwrite", store => store.add(record));
      }
      await refreshFiles();
      setNotice("Upload complete. Files are stored only in this browser on this device.");
    } catch { setNotice("Could not save files. Check available device storage and browser permissions."); }
    finally { setBusy(false); }
  }
  async function removeFile(id) {
    if (!window.confirm("Delete this file from this device's ORION workspace?")) return;
    await withStore("readwrite", store => store.delete(id));
    if (previewId === id) setPreviewId("");
    await refreshFiles();
  }
  function downloadFile(file) {
    const url = URL.createObjectURL(file.blob);
    const a = document.createElement("a"); a.href = url; a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const visibleFiles = useMemo(() => files.filter(file => file.name.toLowerCase().includes(query.toLowerCase())), [files, query]);
  const preview = files.find(file => file.id === previewId);
  return <main style={styles.shell}><div style={styles.wrap}>
    <header style={styles.header}><div><div style={styles.brand}>✨ ORION Workspace</div><div style={styles.muted}>Browser preview + private, on-device file space</div></div><a href="/" style={{ ...styles.button, textDecoration: "none" }}>← Back to ORION AI</a></header>
    <div style={styles.tabs}><button style={{ ...styles.button, ...(tab === "browser" ? styles.primary : {}) }} onClick={() => setTab("browser")}>🌐 Browser</button><button style={{ ...styles.button, ...(tab === "files" ? styles.primary : {}) }} onClick={() => setTab("files")}>📁 File Workspace</button></div>
    {notice && <div role="status" style={{ ...styles.card, padding: 12, marginBottom: 12, color: "#334155" }}>{notice}</div>}
    {tab === "browser" ? <section style={styles.card}>
      <h2 style={{ margin: "0 0 12px" }}>Secure public web preview</h2>
      <form onSubmit={navigate} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><input aria-label="Website address" style={{ ...styles.input, flex: "1 1 260px" }} value={address} onChange={e => setAddress(e.target.value)} placeholder="https://example.com" /><button style={{ ...styles.button, ...styles.primary }} type="submit">Go</button></form>
      <p style={styles.muted}>Restricted sandbox preview. No saved logins, cookies, downloads, clicking automation, or typing automation. Sites may refuse iframe embedding.</p>
      <iframe title="Restricted website preview" src={activeUrl} sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" style={{ width: "100%", height: "min(68vh,720px)", minHeight: 360, border: "1px solid #dbe3ed", borderRadius: 12, background: "#fff" }} />
      <p style={styles.muted}>The preview runs inside your browser, not on the ORION server. Browser-level protections and website embedding rules still apply.</p>
    </section> : <section style={styles.card}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}><div><h2 style={{ margin: 0 }}>My files</h2><p style={styles.muted}>Local device storage · maximum 10 MiB per file</p></div><label style={{ ...styles.button, ...styles.primary, display: "inline-block" }}>{busy ? "Saving…" : "＋ Upload files"}<input type="file" multiple accept=".txt,.md,.json,.csv,.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx" onChange={upload} disabled={busy} style={{ display: "none" }} /></label></div>
      <input style={{ ...styles.input, margin: "8px 0 14px" }} value={query} onChange={e => setQuery(e.target.value)} placeholder="Search file names…" aria-label="Search files" />
      {visibleFiles.length === 0 ? <div style={{ border: "1px dashed #cbd5e1", borderRadius: 12, padding: 28, textAlign: "center", color: "#64748b" }}>No files yet. Upload a supported file to begin.</div> : <div style={{ display: "grid", gap: 8 }}>{visibleFiles.map(file => <div key={file.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", border: "1px solid #e5eaf1", borderRadius: 12, padding: 12 }}><div style={{ minWidth: 0 }}><div style={{ fontWeight: 700, overflowWrap: "anywhere" }}>{file.name}</div><div style={styles.muted}>{file.type} · {(file.size / 1024).toFixed(1)} KB · {new Date(file.createdAt).toLocaleString()}</div></div><div style={{ display: "flex", gap: 6 }}><button style={styles.button} onClick={() => setPreviewId(file.id)}>Details</button><button style={styles.button} onClick={() => downloadFile(file)}>Download</button><button style={styles.button} onClick={() => removeFile(file.id)}>Delete</button></div></div>)}</div>}
      {preview && <div style={{ marginTop: 14, padding: 12, background: "#f7f9fc", borderRadius: 12 }}><strong>{preview.name}</strong><p style={styles.muted}>Stored locally in IndexedDB on this device. This file is not uploaded to an ORION server.</p><button style={styles.button} onClick={() => setPreviewId("")}>Close details</button></div>}
      <p style={{ ...styles.muted, marginTop: 16 }}>Privacy note: files stay in this browser profile on this device. Clearing browser data may erase them. Cloud sync, team sharing, server backups, and AI file analysis are not included in this first version.</p>
    </section>}
    <footer style={{ textAlign: "center", padding: 18, ...styles.muted }}>Powered by Dharm AI · ORION Browser & File Workspace V1</footer>
  </div></main>;
}
