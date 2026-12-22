const browserGlobals = {
  window: 'readonly', document: 'readonly', localStorage: 'readonly', fetch: 'readonly', navigator: 'readonly',
  requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly', performance: 'readonly', setTimeout: 'readonly',
  clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly', AbortController: 'readonly', URL: 'readonly',
  URLSearchParams: 'readonly', Intl: 'readonly', getComputedStyle: 'readonly', ResizeObserver: 'readonly', MutationObserver: 'readonly',
  matchMedia: 'readonly', queueMicrotask: 'readonly', structuredClone: 'readonly', console: 'readonly',
}
const nodeGlobals = {
  process: 'readonly', console: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly',
  clearInterval: 'readonly', setImmediate: 'readonly', Buffer: 'readonly', URL: 'readonly', URLSearchParams: 'readonly',
  AbortController: 'readonly', AbortSignal: 'readonly', Intl: 'readonly', performance: 'readonly', fetch: 'readonly',
  TextEncoder: 'readonly', TextDecoder: 'readonly', structuredClone: 'readonly', globalThis: 'readonly',
}

export default [
  { ignores: ['node_modules/**', 'client.js', 'src/shared/provider-logo-data.js', 'src/shared/agent-logos.js'] },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...nodeGlobals, ...browserGlobals } },
    rules: {
      'no-unused-vars': ['error', { args: 'none', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-undef': 'error',
      'no-var': 'error',
      'prefer-const': ['error', { destructuring: 'all' }],
      'eqeqeq': ['error', 'always', { null: 'ignore' }],
      'no-constant-condition': ['error', { checkLoops: false }],
      'no-dupe-keys': 'error',
      'no-duplicate-case': 'error',
      'no-unreachable': 'error',
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
]
