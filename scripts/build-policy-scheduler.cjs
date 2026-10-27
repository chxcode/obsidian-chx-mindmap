// JSZip only needs deferred function calls. Do not install globals or support
// string callbacks, script elements, or legacy browser event fallbacks.
module.exports = function scheduleTask(callback, ...args) {
  if (typeof callback !== 'function') throw new TypeError('A task callback must be a function');
  return setTimeout(() => callback(...args), 0);
};
