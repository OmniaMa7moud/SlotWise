const { Queue } = require("bullmq");
const { createQueueConnection } = require("../config/redis");

const bookingQueue = new Queue("bookingQueue", {
  connection: createQueueConnection(),

  defaultJobOptions: {
    attempts: 3,

    backoff: {
      type: "exponential",
      delay: 1000,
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

module.exports = bookingQueue;
