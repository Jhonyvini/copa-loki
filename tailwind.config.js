/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: { 950: '#050806', 900: '#090F0B', 800: '#0F1912', 700: '#16241B', 600: '#203326' },
        loki: { 400: '#34D399', 500: '#10B981', 600: '#059669', 700: '#047857' },
        rune: { gold: '#D4AF37' },
      },
      fontFamily: { display: ['Cinzel', 'Georgia', 'serif'], sans: ['Inter', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
