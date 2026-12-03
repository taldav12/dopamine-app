// Deep no-op object: any property access or call returns another no-op, so desktop-only
// code paths that are never meant to run on Android can be imported without crashing.
function make(name) {
    const fn = function () {
        return make(name + '()');
    };
    return new Proxy(fn, {
        get(_t, prop) {
            if (prop === Symbol.toPrimitive) return () => '';
            if (prop === 'then') return undefined;
            if (prop === '__esModule') return true;
            if (prop === 'default') return make(name);
            if (prop === 'toString') return () => '';
            return make(name + '.' + String(prop));
        },
        apply() {
            return make(name + '()');
        },
        construct() {
            return make('new ' + name);
        },
    });
}
module.exports = make;
