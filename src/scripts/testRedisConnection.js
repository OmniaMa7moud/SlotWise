const dotenv = require("dotenv");
const IORedis = require("ioredis");

dotenv.config({ path: "./.env" });

const redis = new IORedis({
  host: process.env.REDIS_HOST,
  port: Number(process.env.REDIS_PORT),
  password: process.env.REDIS_PASSWORD,
  ...(process.env.REDIS_TLS === "true" && {
    tls: {},
  }),
});

const testConnection = async () => {
  try {
    const response = await redis.ping();

    console.log("Redis connection successful!");
    console.log("PING response:", response);
  } catch (err) {
    console.error("Redis connection failed:", err.message);
    process.exitCode = 1;
  } finally {
    await redis.quit();
  }
};

testConnection();