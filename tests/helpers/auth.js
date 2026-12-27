// Helpers for API tests. The test file must mock "models/userModel" (with findById)
// before using these, because the auth middleware loads the user through it.
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const User = require("../../models/userModel");
const { query } = require("./mongooseMocks");

exports.oid = () => new mongoose.Types.ObjectId();

// Log in as a user with the given role. Returns the user and the Authorization header.
exports.loginAs = (role, overrides = {}) => {
  const user = {
    _id: exports.oid(),
    role,
    tokenVersion: 0,
    isPasswordChangedAfter: jest.fn(() => false),
    ...overrides,
  };
  User.findById.mockReturnValue(query(user));

  const token = jwt.sign({ id: user._id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET, {
    expiresIn: "1d",
  });
  return { user, auth: { Authorization: `Bearer ${token}` } };
};

// Run an Express handler directly and wait until it responds or calls next().
exports.invoke = (handler, req) =>
  new Promise((resolve) => {
    const res = {};
    res.status = jest.fn(() => res);
    res.json = jest.fn((body) => {
      resolve({ res, body });
      return res;
    });
    handler(req, res, (err) => resolve({ res, err }));
  });
