import "./globals.css";
import PwaRegister from "./pwa-register";
import { headers } from "next/headers";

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

export default async function RootLayout({ children }) {
  // Request headers force dynamic rendering so a CSP nonce is unique per response.
  await headers();
  return (
    <html lang="hi">
      <body>
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
