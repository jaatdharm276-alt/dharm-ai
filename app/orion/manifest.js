export default function manifest() {
  return {
    id: "/orion/",
    name: "ORION AI",
    short_name: "ORION",
    description: "Your Intelligent Companion, powered by Dharm AI.",
    start_url: "/orion/",
    scope: "/orion/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [{ src: "/orion-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
  };
}
