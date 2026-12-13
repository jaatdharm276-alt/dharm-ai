export default function manifest() {
  return {
    id: "/dharm",
    name: "DHARM AI",
    short_name: "DHARM",
    description: "Independent AI platform by Dharmraj Jat.",
    start_url: "/dharm/",
    scope: "/dharm/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    categories: ["productivity", "education"],
    icons: [
      {
        src: "/dharm-icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any maskable",
      },
    ],
  };
}
