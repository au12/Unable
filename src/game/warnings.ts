/** Mode 1 of a ground proximity warning: too fast a descent for the height, on the curves of the real box. */
export function sinking(ft: number, fpm: number): "pullup" | "sinkrate" | null {
  if (ft < 30 || ft > 2450) return null;
  const sink = (ft + 572) / 0.6035;
  if (fpm > Math.max((ft + 1620) / 1.1133, sink)) return "pullup";
  if (fpm > sink) return "sinkrate";
  return null;
}
