"use client";

import { useEffect, useMemo, useState } from "react";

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

function displayName(pathname) {
  const leaf = String(pathname || "").split("/").pop() || "file";
  return leaf.length > 37 ? leaf.slice(37) : leaf;
}

export default function OrionWorkspacePage() {
  const [tab, setTab] = useState("browser");
  const [address, setAddress] = useState("https://example.com");
  const [activeUrl, setActiveUrl] = useState("https://example.com");
  const [notice, se¶»§q«^