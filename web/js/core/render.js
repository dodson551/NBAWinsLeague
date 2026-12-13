// One place every module calls to redraw the current screen. main.js plugs in the real router,
// which avoids import cycles between the router and the screens it draws.
let renderer = () => {};
export function setRenderer(fn) { renderer = fn; }
export function render() { renderer(); }


