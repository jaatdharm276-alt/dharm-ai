"use client";

import { useEffect, useMemo, useState } from "react";
import { validateWorkspaceUpload } from "../../../lib/orion-workspace-client-policy.mjs";

const styles = {
  shell: { minHeight: "100dvh", background: "#f7faf8", color: "#17251e", fontFamily: "Arial,sans-serif", padding: "max(16px,env(safe-area-inset-top)) 16px max(24px,env(safe-area-inset-bottom))", boxSizing: "border-box", overflowX: "hidden" },
  wrap: { width: "100%", maxWidth: 900, margin: "0 auto", minWidth: 0 },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 20 },
  brand: { fontSize: 23, fontWeight: 800, letterSpacing: "-.4px" },
  muted: { color: "#64736b", fontSize: 13, lineHeight: 1.5 },
  card: { background: "#fff", border: "1px solid #e2ebe5", borderRadius: 16, padding: 16, boxShadow: "0 4px 18px rgba(20,45,30,.04)", minWidth: 0 },
  button: { border: "1px solid #d7e3db", background: "#fff", color: "#24382d", borderRadius: 10, padding: "10px 13px", fontWeight: 650, cursor: "pointer", textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", minHeight: 40 },
  primary: { background: "#176b45", color: "#fff", border: "1px solid #176b45" },
  input: { width: "100%", minWidth: 0, border: "1px solid #d7e3db", borderRadius: 10, padding: 12, fontSize: 15, boxSizing: "border-box" },
};

export default function DharmWorkspacePage() {
  const [files, setFiles] = useState([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [quota, setQuota] = useState(null);

  useEffect(() => { refreshFiles().catch((error) => setNotice(error.message)); }, []);

  async function refreshFiles() {
    const response = await fetch("/api/workspace/files", { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Private workspace could not be loaded.");
    setFiles((data.files || []).sort((a, b) => new Date(b.uploadedAt || 0) - new Date(a.uploadedAt || 0)));
    setQuota(data.quota || null);
  }

  async function upload(event) {
    const selected = Array.from(event.target.files || []);
    event.target.value = "";
    if (!selected.length) return;
    setBusy(true); setNotice("");
    try {
      const rejected = [];
      let uploaded = 0;
      for (const file of selected) {
        const checked = validateWorkspaceUpload(file);
        if (!checked.allowed) { rejected.push(file.name + ": " + checked.reason); continue; }
        const form = new FormData();
        form.append("file", file);
        const response = await fetch("/api/workspace/files", { method: "POST", body: form });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(file.name + ": " + (data.error || "Upload failed."));
        uploaded += 1;
      }
      await refreshFiles();
      setNotice(rejected.length ? "Uploaded " + uploaded + " file(s). Skipped: " + rejected.join("; ") : "Upload complete. Files are stored in your private workspace.");
    } catch (error) { setNotice(error.message || "Upload failed."); }
    finally { setBusy(false); }
  }

  async function importToKnowledge(pathname) {
    setBusy(true); setNotice("");
    try {
      const response = await fetch("/api/dharm/knowledge/import-workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pathname }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 401) {
          setNotice("Sign in is required before importing files into DHARM Knowledge. Sign in, then return here and press Import again.");
          return;
        }
        throw new Error(data.error || "Could not import this file into DHARM Knowledge.");
      }
      setNotice("Knowledge import complete: " + data.document.title + " · " + data.document.chunkCount + " searchable chunk(s). You can now ask DHARM AI about this document.");
    } catch (error) {
      setNotice(error.message || "Knowledge import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function removeFile(pathname) {
    if (!window.confirm("Delete this file from your private DHARM AI workspace?")) return;
    setBusy(true); setNotice("");
    try {
      const response = await fetch("/api/workspace/files", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pathname }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Delete failed.");
      await refreshFiles();
      setNotice("File deleted.");
    } catch (error) { setNotice(error.message || "Delete failed."); }
    finally { setBusy(false); }
  }

  const visibleFiles = useMemo(() => files.filter((file) => file.pathname.split("/").pop().toLowerCase().includes(query.toLowerCase())), [files, query]);
  const usedBytes = files.reduce((total, file) => total + (Number(file.size) || 0), 0);

  return <main style={styles.shell}><div style={styles.wrap}>
    <header style={styles.header}>
      <div><div style={styles.brand}>✦ DHARM AI Workspace</div><div style={styles.muted}>Private cloud files · session-isolated storage</div></div>
      <a href="/dharm/" style={styles.button}>← Back to DHARM AI</a>
    </header>
    {notice ? <div role="status" aria-live="polite" style={{ ...styles.card, marginBottom: 12, color: "#334155" }}>
      {notice}
      {/Sign in is required/i.test(notice) ? <div style={{ marginTop: 12 }}>
        <a href="/login" style={{ ...styles.button, ...styles.primary }}>Sign in securely</a>
      </div> : null}
    </div> : null}
    <section style={styles.card}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div><h1 style={{ margin: 0, fontSize: 21 }}>My private files</h1><p style={styles.muted}>Only this browser session can list, download or delete its files.</p></div>
        <label style={{ ...styles.button, ...styles.primary, cursor: busy ? "wait" : "pointer" }}>{busy ? "Working…" : "＋ Upload files"}<input type="file" multiple accept=".txt,.md,.json,.csv,.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx" onChange={upload} disabled={busy} style={{ display: "none" }} /></label>
      </div>
      <input style={{ ...styles.input, margin: "10px 0 14px" }} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search file names…" aria-label="Search file names" />
      {quota ? <p style={styles.muted}>{files.length}/{quota.maxFiles} files · {(usedBytes / 1048576).toFixed(2)}/{(quota.maxTotalBytes / 1048576).toFixed(0)} MiB used · maximum {(quota.maxFileBytes / 1048576).toFixed(0)} MiB per file</p> : null}
      {visibleFiles.length === 0 ? <div style={{ border: "1px dashed #cbd8cf", borderRadius: 12, padding: 28, textAlign: "center", color: "#64736b" }}>No files yet. Upload a supported file to begin.</div> :
        <div style={{ display: "grid", gap: 8 }}>{visibleFiles.map((file) => {
          const name = file.pathname.split("/").pop();
          return <div key={file.pathname} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", border: "1px solid #e5ece7", borderRadius: 12, padding: 12, minWidth: 0 }}>
            <div style={{ minWidth: 0, flex: "1 1 180px" }}><div style={{ fontWeight: 700, overflowWrap: "anywhere" }}>{name}</div><div style={styles.muted}>{(file.size / 1024).toFixed(1)} KB · {new Date(file.uploadedAt).toLocaleString()}</div></div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <a style={styles.button} href={"/api/workspace/files/download?pathname=" + encodeURIComponent(file.pathname)}>Download</a>
              <button type="button" style={styles.button} onClick={() => importToKnowledge(file.pathname)} disabled={busy}>Import to DHARM Knowledge</button>
              <button type="button" style={styles.button} onClick={() => removeFile(file.pathname)} disabled={busy}>Delete</button>
            </div>
          </div>;
        })}</div>}
      <button type="button" style={{ ...styles.button, marginTop: 12 }} onClick={() => refreshFiles().catch((error) => setNotice(error.message))} disabled={busy}>↻ Refresh files</button>
    </section>
    <p style={{ ...styles.muted, marginTop: 18, textAlign: "center" }}>Powered by Dharm AI</p>
  </div></main>;
}
