import { tpl } from "../lib/i18n";
interface ProgressRingProps {
  percent: number;
  size?: number;
  stroke?: number;
  label?: string;
  tone?: "green" | "blue" | "pink";
}

export function ProgressRing({
  percent,
  size = 96,
  stroke = 8,
  label,
  tone = "green",
}: ProgressRingProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (clamped / 100) * circumference;

  return (
    <div
      className={`ring ring-${tone}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ?? tpl`진행률 ${clamped}%`}
    >
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
        <circle
          className="ring-track"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
        />
        <circle
          className="ring-value"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference - dash}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="ring-label">{label ?? `${clamped}%`}</span>
    </div>
  );
}
