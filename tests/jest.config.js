module.exports = {
  rootDir: "..",
  testEnvironment: "node",
  testMatch: ["<rootDir>/tests/**/*.test.js"],
  setupFiles: ["<rootDir>/tests/setup/env.js"],
  clearMocks: true,
  reporters: ["<rootDir>/tests/reporters/summaryReporter.js"],
  // DB-backed suites download a MongoDB binary on the first run.
  testTimeout: 120000,
  collectCoverageFrom: [
    "controllers/**/*.js",
    "models/**/*.js",
    "routes/**/*.js",
    "utils/**/*.js",
    "src/**/*.js",
    "!controllers/*_old.js",
    "!src/scripts/**",
  ],
  coverageDirectory: "<rootDir>/tests/coverage",
};
