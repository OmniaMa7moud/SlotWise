const mongoose = require("mongoose");
const dotenv = require("dotenv");

process.on("uncaughtException", (err) => {
  console.log(err.name, err.message);
  console.log("uncaughtException ! Shutting Down...");
  process.exit(1);
});

dotenv.config({ path: "./.env" });
const app = require("./app");
let server = null;

// Define DB
const db = process.env.DATABASE.replace(
  "<PASSWORD>",
  process.env.DATABASE_PASSWORD,
);

//Connect to DB
mongoose
  .connect(db)
  .then(() => {
    console.log("DB Connected Successfully! ");
    startServer();
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

//  Start Server  =====================================================================================
const startServer = () => {
  const port = process.env.PORT || 3000;
  server = app.listen(port, () => {
    console.log("process.env.NODE_ENV", process.env.NODE_ENV);
    console.log(`Listening to Port ${port}....`);
  });
};

process.on("unhandledRejection", (err) => {
  console.log(err.name, err.message);
  console.log("Unhandled Rejection ! Shutting Down...");
  if (server) {
    server.close(() => {
      process.exit(1);
    });
  } else {
    process.exit(1);
  }
});
