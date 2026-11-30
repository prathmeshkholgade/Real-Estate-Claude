// The only file that reads import.meta.env.
export const env = Object.freeze({
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL || '/api',
});
