// Fake of a chainable Mongoose Query: supports .session()/.populate()/.select()
// and resolves to `result` when awaited. Pass `{ reject: err }` to make it reject.
exports.query = (result) => {
  const q = {
    session: jest.fn(() => q),
    populate: jest.fn(() => q),
    select: jest.fn(() => q),
    find: jest.fn(() => q),
    sort: jest.fn(() => q),
    skip: jest.fn(() => q),
    limit: jest.fn(() => q),
    then: (resolve, reject) => {
      const promise = result && result.reject ? Promise.reject(result.reject) : Promise.resolve(result);
      return promise.then(resolve, reject);
    },
  };
  return q;
};

// Run a promise and return the error it rejects with (fails if it resolves).
exports.rejection = async (promise) => {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error("Expected promise to reject");
};

// Validate a Mongoose document without a DB connection; returns the list of error messages.
exports.validationMessages = async (doc) => {
  try {
    await doc.validate();
    return [];
  } catch (err) {
    return Object.values(err.errors).map((e) => e.message);
  }
};
