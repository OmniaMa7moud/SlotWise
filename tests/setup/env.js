// Runs before each test file: make sure tests never use real credentials.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-jwt-secret";
process.env.JWT_EXPIRES_IN = "1d";
process.env.JWT_COOKIE_EXPIRES_IN = "1";
