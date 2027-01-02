"use client";

import { useEffect, useMemo, useState } from "react";
import { validateWorkspaceBrowserUrl, validateWorkspaceUpload } from "../../lib/orion-workspace-client-policy.mjs";

const styles = {
  shell: { minHeight: "100vh", background: "#f7f9fc", color: "#172033", fontFamily: "Arial,sans-serif", padding: 20, boxSizing: "border-box" },
  wrap: { maxWidth: 1180, margin: "0 auto" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 18 },
  brand: { fontSize: 25, fontWeight: 800, letterSpacing: ".2px" },
  muted: { color: "#64748b", fontSize: 13 },
  tabs: { display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" },
  button: { border: "1px solid #d8e0eb", background: "#fff", color: "#172033", borderRadius: 10, padding: "10px 14px", fontWeight: 650, cursor: "pointer", textDecoration: "none" },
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
  const [nativeAndroid, setNativeAndroid] = useState(false);

  useEffect(() => {
    setNativeAndroid(/Android/i.test(navigator.userAgent));
    refreshFiles().catch(() => setNotice("Cloud file storage is unavailable. You can still use the browser preview."));
  }, []);

  async function refreshFiles() {
    const response = await fetch("/api/workspace/files", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load files.");
    setFiles((data.files || []).sort((a,b) => new Date(b.uploadedAt || 0) - new Date(a.uploadedAt || 0)));
  }

  function navigate(event) {
    event.preventDefault();
    const checked = validateWorkspaceBrowserUrl(address);
    if (!checked.allowed) { setNotice(checked.reason); return; }
    const url = new URL(checked.url);
    setAddress(url.toString());
    if (nativeAndroid) {
      window.location.href = "orion://browser?url=" + encodeURIComponent(url.toString());
      setNotice("Opening ORION's on-device Android browser. Use its Click, Type and Read controls.");
    } else {
      setActiveUrl(url.toString());
      setNotice("Website loaded in a restricted preview. Sites may block embedded viewing; cross-origin automation is not available in a normal PWA.");
    }
  }

  async function upload(event) {
    const selected = Array.from(event.target.files || []);
    event.target.value = "";
    if (!selected.length) return;
    setBusy(true); setNotice("");
    try {
      const rejected = [];
      let uploadedCount = 0;
      for (const file of selected) {
        const checked = validateWorkspaceUpload(file);
        if (!checked.allowed) { rejected.push(file.name + ": " + checked.reason); continue; }
        const form = new FormData();
        form.append("file", file);
        const response = await fetch("/api/workspace/files", { method: "POST", body: form });
        const data = await response.json();
        if (!response.ok) throw new Error(file.name + ": " + (data.error || "Upload failed."));
        uploadedCount += 1;
      }
      await refreshFiles();
      setNotice(rejected.length
        ? "Uploaded " + uploadedCount + " file(s). Skipped: " + rejected.join("; ")
        : "Upload complete. Files are stored in your private cloud workspace.");
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }

  async function importToDharmKnowledge(pathname) {
    setBusy(true); setNotice("");
    try {
      const response = await fetch("/api/dharm/knowledge/import-workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pathname }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not import this file into DHARM Knowledge.");
      setNotice("Imported into DHARM Knowledge and indexed: " + data.document.title + " · " + data.document.chunkCount + " chunk(s). You can now ask Chat Mode questions about it.");
    } catch (error) {
      setNotice(error.message || "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function removeFile(pathname) {
    if (!window.confirm("Delete this file from your ORION cloud workspace?")) return;
    setBusy(true);
    try {
      const response = await fetch("/api/workspace/files", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pathname }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Delete failed.");
      await refreshFiles();
      setNotice("File deleted.");
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }

  const visibleFiles = useMemo(() => files.filter(file => file.pathname.split("/").pop().toLowerCase().includes(query.toLowerCase())), [files, query]);

  return <main style={styles.shell}><div style={styles.wrap}>
    <header style={styles.header}><div><div style={styles.brand}>✨ ORION Workspace</div><div style={styles.muted}>On-device browser + private cloud file space</div></div><a href="/" style={styles.button}>← Back to ORION AI</a></header>
    <div style={styles.tabs}>
      <button style={{ ...styles.button, ...(tab === "browser" ? styles.primary : {}) }} onClick={() => setTab("browser")}>🌐 Browser</button>
      <button style={{ ...styles.button, ...(tab === "files" ? styles.primary : {}) }} onClick={() => setTab("files")}>📁 Cloud Files</button>
    </div>
    {notice && <div role="status" style={{ ...styles.card, padding: 12, marginBottom: 12, color: "#334155" }}>{notice}</div>}
    {tab === "browser" ? <section style={styles.card}>
      <h2 style={{ margin: "0 0 12px" }}>ORION Browser</h2>
      <form onSubmit={navigate} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input aria-label="Website address" style={{ ...styles.input, flex: "1 1 260px" }} value={address} onChange={e => setAddress(e.target.value)} placeholder="https://example.com" />
        <button style={{ ...styles.button, ...styles.primary }} type="submit">Open</button>
      </form>
      {nativeAndroid ? <p style={styles.muted}>Android app mode: opens the local ORION browser with native Click, Type and Read controls. No cloud browser server is used.</p> : <>
        <p style={styles.muted}>Web preview mode: restricted iframe only. Cross-origin page inspection and automation require the Android app's local browser runtime.</p>
        <iframe title="Restricted website preview" src={activeUrl} sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" style={{ width: "100%", height: "min(68vh,720px)", minHeight: 360, border: "1px solid #dbe3ed", borderRadius: 12, background: "#fff" }} />
      </>}
    </section> : <section style={styles.card}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div><h2 style={{ margin: 0 }}>My Cloud Files</h2><p style={styles.muted}>Private session workspace · maximum 10 MiB per file</p></div>
        <label style={{ ...styles.button, ...styles.primary, display: "inline-block" }}>{busy ? "Uploading…" : "＋ Upload files"}<input type="file" multiple accept=".txt,.md,.json,.csv,.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx" onChange={upload} disabled={busy} style={{ display: "none" }} /></label>
      </div>
      <input style={{ ...styles.input, margin: "8px 0 14px" }} value={query} onChange={e => setQuery(e.target.value)} placeholder="Search file names…" aria-label="Search files" />
      {visibleFiles.length === 0 ? <div style={{ border: "1px dashed #cbd5e1", borderRadius: 12, padding: 28, textAlign: "center", color: "#64748b" }}>No files yet. Upload a supported file to begin.</div> :
        <div style={{ display: "grid", gap: 8 }}>{visibleFiles.map(file => {
          const name = file.pathname.split("/").pop();
          return <div key={file.pathname} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", border: "1px solid #e5eaf1", borderRadius: 12, padding: 12 }}>
            <div style={{ minWidth: 0 }}><div style={{ fontWeight: 700, overflowWrap: "anywhere" }}>{name}</div><div style={styles.muted}>{(file.size / 1024).toFixed(1)} KB · {new Date(file.uploadedAt).toLocaleString()}</div></div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <a style={styles.button} href={"/api/workspace/files/download?pathname=" + encodeURIComponent(file.pathname)}>Download</a>
              <button style={styles.button} onClick={() => importToDharmKnowledge(file.pathname)} disabled={busy}>Import to DHARM Knowledge</button>
              <button style={styles.button} onClick={() => removeFile(file.pathname)} disabled={busy}>Delete</button>
            </div>
          </div>;
        })}</div>}
      <button style={{ ...styles.button, marginTop: 12 }} onClick={refreshFiles} disabled={busy}>↻ Refresh files</button>
    </section>}
    <p style={{ ...styles.muted, marginTop: 18 }}>Powered by Dharm AI</p>
  </div></main>;
}
