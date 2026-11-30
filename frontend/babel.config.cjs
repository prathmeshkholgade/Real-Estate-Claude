// Used by Jest only (Vite builds the app). CJS because the package is ESM.
module.exports = {
  presets: [
    ['@babel/preset-env', { targets: { node: 'current' }, modules: false }],
    ['@babel/preset-react', { runtime: 'automatic' }],
  ],
};
