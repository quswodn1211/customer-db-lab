// A drag cancels the hold. Never open the inspector while moving or resizing.
export function createHold(open, schedule = setTimeout, cancel = clearTimeout) {
  let timer = null, opened = false;
  const stop = () => { if (timer !== null) cancel(timer); timer = null; };
  return {
    start() { stop(); opened = false; timer = schedule(() => { timer = null; opened = true; open(); }, 550); },
    move(dx, dy) { if (Math.hypot(dx, dy) > 8) stop(); return opened; },
    stop,
  };
}
