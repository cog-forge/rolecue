export function summarize(samples: number[]) {
  const a = [...samples].sort((x, y) => x - y);
  const percentile = (p: number) => a[Math.ceil(a.length * p) - 1];
  return {
    frames: a.length,
    fps: +((1000 * a.length) / a.reduce((x, y) => x + y, 0)).toFixed(2),
    p50: percentile(0.5),
    p95: percentile(0.95),
    overBudget: a.filter((x) => x > 16.7).length,
  };
}
