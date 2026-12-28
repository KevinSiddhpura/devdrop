import { cn } from 'cn';

export function Meter({ value, label, className, tone = 'bg-to' }) {
  const text = `${value}%`;
  const layer = 'absolute inset-0 grid place-items-center text-sm font-semibold tabular-nums';
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} className={cn('relative h-6 overflow-hidden rounded-sm border border-input bg-background', className)}>
      <span aria-hidden="true" className={layer}>{text}</span>
      <span aria-hidden="true" className={cn(layer, tone, 'text-on-badge transition-[clip-path] duration-500')} style={{ clipPath: `inset(0 ${100 - value}% 0 0)` }}>{text}</span>
    </div>
  );
}
