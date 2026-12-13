export const metadata = {
  title: "DHARM AI — Independent AI Platform",
  description: "Chat directly with DHARM AI, an independent AI platform.",
  applicationName: "DHARM AI",
  manifest: "/dharm/manifest.webmanifest",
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

export default function DharmLayout({ children }) {
  return children;
}
