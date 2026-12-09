/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#172033",
        muted: "#778198",
        canvas: "#f6f7fb",
        brand: "#6558e8",
      },
    },
  },
  plugins: [],
};
