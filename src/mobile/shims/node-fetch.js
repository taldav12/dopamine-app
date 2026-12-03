const f = (...a) => window.fetch(...a);
f.default = f;
module.exports = f;
