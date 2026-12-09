/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F8FAFC',
        card: '#FFFFFF',
        line: '#E2E8F0',
        navy: { DEFAULT: '#08162E', deep: '#050E1F' },
        champagne: '#C5A059',
      },
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'sans-serif',
        ],
      },
      boxShadow: {
        card: '0 1px 2px rgba(8, 22, 46, 0.05)',
        hover: '0 10px 28px -10px rgba(8, 22, 46, 0.22)',
        drawer: '-12px 0 40px -12px rgba(8, 22, 46, 0.25)',
      },
    },
  },
  plugins: [],
};
