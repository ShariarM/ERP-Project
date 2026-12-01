export default {
  content: ['./client/**/*.html', './client/src/**/*.js'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'Segoe UI', 'system-ui', 'sans-serif']
      },
      colors: {
        brand: {
          50: '#eef2ff', 100: '#e0e7ff', 200: '#c7d2fe', 300: '#a5b4fc', 400: '#818cf8',
          500: '#6366f1', 600: '#4f46e5', 700: '#4338ca', 800: '#3730a3', 900: '#312e81'
        },
        ink: { DEFAULT: '#1e1b3a', soft: '#5b5a76', muted: '#9a99b0' },
        canvas: '#f6f6fb'
      },
      boxShadow: {
        soft: '0 1px 2px rgba(30,27,58,.04), 0 8px 24px -12px rgba(30,27,58,.12)',
        lift: '0 2px 4px rgba(30,27,58,.06), 0 18px 40px -16px rgba(79,70,229,.35)'
      },
      borderRadius: { '2xl': '1.1rem', '3xl': '1.5rem' },
      keyframes: {
        rise: { '0%': { opacity: 0, transform: 'translateY(8px)' }, '100%': { opacity: 1, transform: 'none' } }
      },
      animation: { rise: 'rise .45s cubic-bezier(.2,.7,.2,1) both' }
    }
  },
  plugins: []
};
