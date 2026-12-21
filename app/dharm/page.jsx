import DharmGalaxyHome from "./galaxy-home";

export const metadata = {
  title: "DHARM AI — Chat",
  description: "Chat with DHARM AI.",
  applicationName: "DHARM AI",
  robots: { index: true, follow: true },
};

export default function DharmDirectPage() {
  return <DharmGalaxyHome />;
}
