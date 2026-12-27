jest.mock("ioredis", () => jest.fn());

const OLD_ENV = process.env;

// The config reads process.env when it is loaded, so load a fresh copy per test.
const loadConfig = (env) => {
  process.env = { ...OLD_ENV, ...env };
  jest.resetModules();
  const IORedis = require("ioredis");
  return { IORedis, config: require("../../../src/config/redis") };
};

afterAll(() => {
  process.env = OLD_ENV;
});

describe("redis config", () => {
  const env = { REDIS_HOST: "redis.test", REDIS_PORT: "6380", REDIS_PASSWORD: "secret", REDIS_TLS: undefined };

  it("creates a queue connection from the REDIS_* variables with a single retry", () => {
    const { IORedis, config } = loadConfig(env);

    config.createQueueConnection();

    expect(IORedis).toHaveBeenCalledWith({
      host: "redis.test",
      port: 6380,
      password: "secret",
      maxRetriesPerRequest: 1,
    });
  });

  it("creates a worker connection that retries forever (required by BullMQ workers)", () => {
    const { IORedis, config } = loadConfig(env);

    config.createWorkerConnection();

    expect(IORedis).toHaveBeenCalledWith(expect.objectContaining({ host: "redis.test", maxRetriesPerRequest: null }));
  });

  it("enables TLS only when REDIS_TLS is 'true'", () => {
    const withTls = loadConfig({ ...env, REDIS_TLS: "true" });
    withTls.config.createQueueConnection();
    expect(withTls.IORedis.mock.calls[0][0].tls).toEqual({});

    const withoutTls = loadConfig({ ...env, REDIS_TLS: "false" });
    withoutTls.config.createQueueConnection();
    expect(withoutTls.IORedis.mock.calls[0][0]).not.toHaveProperty("tls");
  });

  it("creates a new connection on every call", () => {
    const { IORedis, config } = loadConfig(env);

    config.createQueueConnection();
    config.createQueueConnection();

    expect(IORedis).toHaveBeenCalledTimes(2);
  });
});
