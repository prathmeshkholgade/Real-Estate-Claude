// Numeric limits shared by the Joi schemas and the migrations (VARCHAR lengths, page sizes).
export const LIMITS = {
  pagination: {
    defaultPage: 1,
    defaultPageSize: 20,
    maxPageSize: 100,
  },
};
