/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        gis: {
          bg: '#0B1120',
          panel: '#111827',
          card: '#182235',
          border: '#263248',
          accent: '#6366F1',
          violet: '#8B5CF6',
          electric: '#3B82F6',
        },
      },
    },
  },
  plugins: [],
};
