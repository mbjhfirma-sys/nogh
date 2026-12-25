import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        primary: "#003594",
        "on-primary": "#ffffff",
        "primary-container": "#004ac6",
        "on-primary-container": "#b8c8ff",
        "primary-fixed": "#dbe1ff",
        "on-primary-fixed-variant": "#003ea8",
        background: "#f8f9fa",
        "on-background": "#191c1d",
        surface: "#f8f9fa",
        "on-surface": "#191c1d",
        "on-surface-variant": "#434654",
        "surface-variant": "#e1e3e4",
        "surface-bright": "#f8f9fa",
        "surface-dim": "#d9dadb",
        "surface-container-lowest": "#ffffff",
        "surface-container-low": "#f3f4f5",
        "surface-container": "#edeeef",
        "surface-container-high": "#e7e8e9",
        "surface-container-highest": "#e1e3e4",
        outline: "#737686",
        "outline-variant": "#c3c6d6",
        error: "#ba1a1a",
        "on-error": "#ffffff",
        "error-container": "#ffdad6",
        "on-error-container": "#93000a",
        secondary: "#4b41e1",
        "on-secondary": "#ffffff",
        "secondary-container": "#655dfb",
        "on-secondary-container": "#fffbff",
        tertiary: "#6e2700",
        "on-tertiary": "#ffffff",
        "tertiary-container": "#943700",
        "on-tertiary-container": "#ffba9d",
        // Public marketing site only. Named after what a carpenter handles:
        // iron-oxide paint, planed pine, tarred timber.
        mk: {
          ink: "#221813",
          body: "#5b4e47",
          line: "#e5ddd6",
          rust: "#b23a0e",
          "rust-dark": "#8b2b08",
          pine: "#f0cd8d",
          "pine-light": "#fbf0da",
          "pine-edge": "#b98742",
          tar: "#2b160b",
          "tar-deep": "#1d0e06",
        },
      },
      borderRadius: {
        DEFAULT: "0.25rem",
        lg: "0.5rem",
        xl: "0.75rem",
        full: "9999px",
      },
      spacing: {
        gutter: "16px",
        base: "8px",
        "container-padding": "24px",
        "section-gap": "40px",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        // Public marketing site only (loaded in app/(marketing)/layout.tsx).
        // Product mockups on those pages switch back to font-sans, because
        // that is what the real app is set in.
        serif: ["var(--font-fraunces)", "Georgia", "serif"],
        brand: ["var(--font-schibsted)", "system-ui", "sans-serif"],
      },
      fontSize: {
        display: ["48px", { lineHeight: "1.1", letterSpacing: "-0.02em", fontWeight: "700" }],
        "headline-lg": ["32px", { lineHeight: "40px", letterSpacing: "-0.01em", fontWeight: "600" }],
        "headline-md": ["24px", { lineHeight: "32px", fontWeight: "600" }],
        "title-lg": ["18px", { lineHeight: "28px", fontWeight: "600" }],
        "body-lg": ["16px", { lineHeight: "24px", fontWeight: "400" }],
        "body-md": ["14px", { lineHeight: "20px", fontWeight: "400" }],
        "label-md": ["12px", { lineHeight: "16px", letterSpacing: "0.01em", fontWeight: "500" }],
        "headline-lg-mobile": ["24px", { lineHeight: "32px", fontWeight: "600" }],
        "mk-hero": ["clamp(2.625rem, 6vw, 5rem)", { lineHeight: "1.04", letterSpacing: "-0.025em", fontWeight: "380" }],
        "mk-h2": ["clamp(2rem, 3.8vw, 3.125rem)", { lineHeight: "1.1", letterSpacing: "-0.02em", fontWeight: "380" }],
        "mk-h3": ["clamp(1.5rem, 2.3vw, 1.875rem)", { lineHeight: "1.2", letterSpacing: "-0.01em", fontWeight: "400" }],
        "mk-lead": ["clamp(1.0625rem, 1.4vw, 1.25rem)", { lineHeight: "1.55" }],
        "mk-copy": ["1.0625rem", { lineHeight: "1.65" }],
      },
    },
  },
  plugins: [],
};

export default config;
