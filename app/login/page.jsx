export const metadata = {
  title: "Sign in | ORION AI",
  description: "Securely sign in to ORION AI with GitHub.",
};

export default function LoginPage() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#f8fafc", color: "#0f172a" }}>
      <section style={{ width: "100%", maxWidth: 420, border: "1px solid #e2e8f0", borderRadius: 20, padding: 28, background: "#fff", boxShadow: "0 12px 40px rgba(15,23,42,.06)" }}>
        <p style={{ margin: 0, fontSize: 13, fontWeight: 700, letterSpacing: 2, color: "#2563eb" }}>ORION AI</p>
        <h1 style={{ margin: "12px 0 8px", fontSize: 28, lineHeight: 1.2 }}>Sign in securely</h1>
        <p style={{ margin: "0 0 24px", color: "#475569", lineHeight: 1.6 }}>Use your GitHub account to create or access your private ORION workspace.</p>
        <a href="/api/auth/github" style={{ display: "block", textAlign: "center", padding: "13px 18px", borderRadius: 12, background: "#0f172a", color: "#fff", fontWeight: 700, textDecoration: "none" }}>Continue with GitHub</a>
        <p style={{ margin: "18px 0 0", fontSize: 12, color: "#64748b", lineHeight: 1.6 }}>Your login session is stored as a revocable token hash in ORION's PostgreSQL database. ORION never stores your GitHub password.</p>
        <p style={{ margin: "22px 0 0", fontSize: 12, color: "#64748b" }}>Powered by Dharm AI</p>
      </section>
    </main>
  );
}
