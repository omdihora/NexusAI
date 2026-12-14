/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Geist', 'Manrope', 'Segoe UI', 'sans-serif'],
      },
      colors: {
        nexus: {
          bg: '#08090D',
          surface: '#111218',
          card: '#171922',
          border: '#252833',
          violet: '#8B5CF6',
          indigo: '#6366F1',
          cyan: '#22D3EE',
        },
      },
    },
  },
  plugins: [],
};
