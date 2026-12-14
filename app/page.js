import { redirect } from "next/navigation";

// DHARM AI is the primary product entry point. ORION AI remains available at /orion/.
export default function HomePage() {
  redirect("/dharm/");
}
