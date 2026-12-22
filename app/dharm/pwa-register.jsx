"use client";

import { useEffect } from "react";

export default function DharmPwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/dharm/sw.js", { scope: "/dharm/" }).catch((error) => {
      console.warn("DHARM AI service worker registration failed:", error);
    });
  }, []);
  return null;
}
