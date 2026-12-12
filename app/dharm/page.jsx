import DharmChat from "./dharm-chat";

export const metadata = {
  title: "DHARM AI — Independent AI Platform",
  description: "Chat directly with DHARM AI, an independent AI platform.",
  applicationName: "DHARM AI",
  robots: { index: true, follow: true },
};

export default function DharmDirectPage() {
  return <DharmChat />;
}
