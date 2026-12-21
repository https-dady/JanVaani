/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brandBlack: '#000000',
        darkSurface: '#141E2B',
        brandOrange: '#FD8549',
        brandYellow: '#FFC123',
        lightBg: '#F1F3F5',
        warmCanvas: '#FAF8F3',
        brandGreen: '#0E7A5F',
        mintSoft: '#E5F5ED'
      },
      fontFamily: {
        sans: ['Manrope', 'Inter', 'system-ui', 'sans-serif']
      }
    }
  },
  plugins: []
};
