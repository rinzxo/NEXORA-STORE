import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class", '[data-theme="dark"]'],
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "#09090b",
        surface: "#121216",
        panel: "#16161b",
        ink: "#f4f4f5",
        accent: "#DC2626",
        accentSoft: "#EF4444",
        border: "rgba(255, 255, 255, 0.10)",
      },
      fontFamily: {
        sans: ["var(--font-app-sans)"],
      },
      boxShadow: {
        soft: "0 18px 45px rgba(220, 38, 38, 0.16)",
        float: "0 28px 80px rgba(0, 0, 0, 0.55)",
      },
      backgroundImage: {
        "market-glow":
          "radial-gradient(circle at top left, rgba(220,38,38,0.14), transparent 28%), radial-gradient(circle at 85% 10%, rgba(185,28,28,0.10), transparent 24%), linear-gradient(180deg, #09090b 0%, #0d0d11 100%)",
      },
      keyframes: {
        ripple: {
          "0%": { transform: "scale(0.94)", opacity: "0.42" },
          "70%": { transform: "scale(1.08)", opacity: "0" },
          "100%": { transform: "scale(1.1)", opacity: "0" }
        },
        shimmer: {
          "0%": { backgroundPosition: "200% 0" },
          "100%": { backgroundPosition: "-200% 0" }
        },
        typing: {
          "0%, 100%": { width: "0%" },
          "55%, 90%": { width: "100%" }
        },
        caret: {
          "0%, 45%": { opacity: "1" },
          "50%, 100%": { opacity: "0" }
        },
        pingSoft: {
          "0%": { transform: "scale(1)", opacity: "0.5" },
          "100%": { transform: "scale(1.8)", opacity: "0" }
        },
        idleShine: {
          "0%": { transform: "translateX(-160%) skewX(-22deg)", opacity: "0" },
          "12%": { opacity: "0.24" },
          "26%": { opacity: "0.95" },
          "40%": { transform: "translateX(190%) skewX(-22deg)", opacity: "0" },
          "100%": { transform: "translateX(190%) skewX(-22deg)", opacity: "0" }
        },
        marquee: {
          "0%": { transform: "translateX(0)" },
          "100%": { transform: "translateX(calc(-50% - 0.5rem))" }
        },
        ringCart: {
          "0%, 100%": { transform: "rotate(0deg) scale(1)" },
          "10%": { transform: "rotate(15deg) scale(1.15)" },
          "20%": { transform: "rotate(-10deg) scale(1.15)" },
          "30%": { transform: "rotate(15deg) scale(1.15)" },
          "40%": { transform: "rotate(-10deg) scale(1.15)" },
          "50%": { transform: "rotate(0deg) scale(1)" },
        }
      },
      animation: {
        ripple: "ripple 1.7s ease-out infinite",
        shimmer: "shimmer 5s linear infinite",
        typing: "typing 6s steps(24, end) infinite",
        caret: "caret 0.9s step-end infinite",
        pingSoft: "pingSoft 2s ease-out infinite",
        idleShine: "idleShine 4.8s ease-in-out infinite",
        marquee: "marquee 40s linear infinite",
        ringCart: "ringCart 2s ease-in-out infinite"
      },
    },
  },
  plugins: [],
};

export default config;
