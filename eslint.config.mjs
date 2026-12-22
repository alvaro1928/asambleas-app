import next from 'eslint-config-next/core-web-vitals'

const config = [
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      'templates/**',
      'scripts/**',
      'k6/**',
      'public/**',
      'next-env.d.ts',
    ],
  },
  ...next,
  {
    rules: {
      // Reglas nuevas de React Compiler: el código carga datos en useEffect a propósito. Aviso, no error, hasta migrarlo.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
    },
  },
]

export default config
