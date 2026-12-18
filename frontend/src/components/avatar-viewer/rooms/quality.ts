// Three consecutive two-second windows below 50 FPS. Ignore suspended tabs.
export function slowWindow() {
  let frames = 0,
    elapsed = 0,
    slow = 0;
  return (dt: number) => {
    if (dt > 0.5) {
      frames = elapsed = slow = 0;
      return false;
    }
    frames++;
    elapsed += dt;
    if (elapsed < 2) return false;
    slow = frames / elapsed < 50 ? slow + 1 : 0;
    frames = elapsed = 0;
    return slow === 3;
  };
}
