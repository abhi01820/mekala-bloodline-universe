import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        parchment: {
          50: "#FDFBF7",
          100: "#F8F3E8",
          200: "#EFE5D1",
          300: "#E2D1B2",
        },
        heritage: {
          900: "#172A24",
          800: "#1F3A31",
          700: "#284B3F",
          600: "#356152",
          500: "#4A7C6A",
        },
        gold: {
          400: "#D5B163",
          500: "#B8903D",
          600: "#96732C",
          700: "#75581F",
        },
        crimson: {
          600: "#9B2C2C",
          700: "#7B2020",
        },
      },
      fontFamily: {
        serif: ["var(--font-serif)", "Georgia", "serif"],
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 6px 24px -6px rgba(23, 42, 36, 0.12), 0 2px 6px -2px rgba(23, 42, 36, 0.06)",
        floating: "0 12px 32px -8px rgba(23, 42, 36, 0.18), 0 4px 10px -2px rgba(23, 42, 36, 0.08)",
      },
    },
  },
  plugins: [],
};

export default config;
