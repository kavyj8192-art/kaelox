/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        obsidian: "#070B14",
        cockpit: "#0A101E",
        panel: "#0D1527",
        edge: "rgba(0, 212, 255, 0.22)",
        electric: "#00D4FF",
        electricDeep: "#0A84FF",
        ice: "#E6F1FF",
        slateHud: "#8CA4C4",
        mutedHud: "#4D668A",
        // Keep legacy utility aliases mapped into the cohesive electric-obsidian palette
        cyanHud: "#00D4FF",
        emeraldHud: "#00D4FF",
        amberHud: "#0A84FF",
        crimsonHud: "#FF4D6D",
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "sans-serif"],
        mono: ["JetBrains Mono", "Fira Code", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        glow: "0 0 24px rgba(0, 212, 255, 0.14)",
        glowStrong: "0 0 36px rgba(0, 212, 255, 0.24)",
        glowDeep: "0 0 22px rgba(10, 132, 255, 0.18)",
        panel: "0 8px 32px rgba(2, 6, 16, 0.65), inset 0 1px 0 rgba(0, 212, 255, 0.08)",
      },
    },
  },
  plugins: [],
};
