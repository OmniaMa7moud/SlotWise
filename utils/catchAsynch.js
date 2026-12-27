module.exports = (fn) => {
  // return a shalow function because we need all handlers to assign a function not a return from a function
  return (req, res, next) => {
    fn(req, res, next).catch((err) => next(err)); // = .catch(next)
  };
};
