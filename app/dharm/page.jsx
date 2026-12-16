import DharmGalaxyHome from "./galaxy-home";

export const metadata = {
  title: "DHARM AI — ORION AI Galaxy Interface",
  description: "DHARM AI holographic galaxy dashboard with chat, agent, research, workspace and India node.",
  applicationName: "DHARM AI",
  robots: { index: true, follow: true },
};

export default function DharmDirectPage() {
  return <DharmGalaxyHome />;
}
