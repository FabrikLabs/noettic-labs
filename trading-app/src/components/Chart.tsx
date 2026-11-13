"use client";

export function Chart({ points, up }: { points: number[]; up: boolean }) {
  const W = 320;
  const H = 120;
  const color = up ? "var(--gain)" : "var(--loss)";

  if (points.length < 2) {
    return (
      <div className="chart" aria-hidden="true">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
          <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="var(--line)" strokeWidth="2" strokeDasharray="2 6" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    );
  }

  const min = Math.min(...points);
  const max = Math.max(...points);
  const flat = max === min;
  const span = max - min || 1;
  const pad = 10;
  const xy = points.map((v, i) => {
    const x = (i / (points.length - 1)) * W;
    const y = flat ? H / 2 : pad + (1 - (v - min) / span) * (H - pad * 2);
    return [x, y] as const;
  });
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const area = `${line} L${W} ${H} L0 ${H} Z`;

  return (
    <div className="chart" role="img" aria-label={`Chart of your total, from ${points[0].toFixed(2)} dollars to ${points[points.length - 1].toFixed(2)} dollars`}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <defs>
          <linearGradient id="fade" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.18" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#fade)" />
        <path d={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}
