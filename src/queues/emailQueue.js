const { Queue } = require("bullmq");
const { createQueueConnection } = require("../config/redis");

const emailQueue = new Queue("emailQueue", {
  connection: createQueueConnection(),

  defaultJobOptions: {
    attempts: 5,

    backoff: {
      type: "exponential",
      delay: 2000,
    },

    removeOnComplete: {
      age: 24 * 60 * 60,
      count: 1000,
    },

    removeOnFail: {
      age: 7 * 24 * 60 * 60,
    },
  },
});

module.exports = emailQueue;
