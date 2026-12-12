import DharmChat from "./dharm-chat";

export const metadata = {
  title: "DHARM AI — Independent AI Platform",
  description: "Chat directly with DHARM AI, the independent intelligence platform powering ORION AI.",
  applicationName: "DHARM AI",
  robots: { index: true, follow: true },
};

export default function DharmDirectPage() {
  return <DharmChat />;
}
