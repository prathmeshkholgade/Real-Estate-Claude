// Column types shared by the models that Sequelize has no DataType for. They must equal the
// migration (backend/src/migrations/20261130120000-create-auth-schema.cjs), which is the source of
// truth for the schema.

// Hashes (hex SHA-256 / HMAC-SHA-256, bcrypt) and token ids: ASCII, compared exactly.
export const asciiChar = (length) => `CHAR(${length}) CHARACTER SET ascii COLLATE ascii_bin`;
