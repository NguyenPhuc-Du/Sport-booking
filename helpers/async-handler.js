/**
 * Wrap an async Express route handler and forward any rejected promise to next(err).
 * @param {Function} handler Async controller (req, res, next).
 * @returns {Function} Express middleware function.
 */
function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

module.exports = asyncHandler;
