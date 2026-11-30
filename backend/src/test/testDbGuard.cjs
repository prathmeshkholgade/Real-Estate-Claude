// Refuses to run tests against anything but a *_test database.
require('../config/loadEnv.cjs');

const assertTestDb = () => {
  const name = process.env.DB_NAME_TEST ?? '';
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Tests must run with NODE_ENV=test (use "npm test -w backend").');
  }
  if (!process.env.DB_USER) {
    throw new Error('DB_USER is empty: fill in backend/.env (see backend/env.example).');
  }
  if (!/_test$/.test(name)) {
    throw new Error(`Refusing to run tests: DB_NAME_TEST must end with "_test" (got "${name}").`);
  }
  return name;
};

module.exports = { assertTestDb };
