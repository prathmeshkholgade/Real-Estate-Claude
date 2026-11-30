// Numeric limits shared by Zod schemas and migrations (VARCHAR lengths, page sizes).
export const LIMITS = {
  pagination: {
    defaultPage: 1,
    defaultPageSize: 20,
    maxPageSize: 100,
  },
};
