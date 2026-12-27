const IORedis = require("ioredis");

const redisOptions = {
  host: process.env.REDIS_HOST,
  port: Number(process.env.REDIS_PORT),
  password: process.env.REDIS_PASSWORD,
  maxRetriesPerRequest: 1,
};

if (process.env.REDIS_TLS === "true") {
  redisOptions.tls = {};
}

const createQueueConnection = () => {
  return new IORedis(redisOptions);
};

const createWorkerConnection = () => {
  return new IORedis({
    ...redisOptions,
    maxRetriesPerRequest: null,
  });
};

module.exports = {
  createQueueConnection,
  createWorkerConnection,
};
