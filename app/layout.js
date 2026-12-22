import "./globals.css";
import PwaRegister from "./pwa-register";\nimport { headers } from "next/headers";

export const metadata = {
  title: "DHARM AI",
  description: "Independent AI platform by Dharmraj Jat.",
  applicationName: "DHARM AI",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "DHARM AI",
  },
  icons: {
    icon: "/dharm-icon.svg",
    apple: "/dharm-icon.svg",
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

export default async function RootLayout({ children }) {\n  await headers(); // Required for fresh per-request CSP nonces; static HTML cannot safely carry a nonce.
  return (
    <html lang="hi">
      <body>
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
