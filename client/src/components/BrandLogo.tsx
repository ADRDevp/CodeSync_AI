interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { img: string; text: string; badge: string }> = {
  sm: {
    img: 'h-7 w-auto',
    text: 'text-sm font-bold tracking-tight text-white',
    badge: 'rounded-lg border border-slate-700/80 bg-slate-950/80 px-1.5 py-1',
  },
  md: {
    img: 'h-9 w-auto',
    text: 'text-lg font-bold tracking-tight text-white',
    badge: 'rounded-xl border border-slate-700/80 bg-slate-950/80 px-2 py-1.5',
  },
  lg: {
    img: 'h-20 w-auto',
    text: 'text-xl font-bold tracking-tight text-white',
    badge: 'rounded-2xl border border-slate-700/70 bg-slate-950/80 px-5 py-3.5 shadow-inner',
  },
};

export function BrandLogo({ size = 'md', showWordmark = true, className = '' }: BrandLogoProps) {
  const styles = SIZE_CLASSES[size];

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`.trim()}>
      <span className={`inline-flex items-center justify-center ${styles.badge}`}>
        <img
          src="/logo.png"
          width={171}
          height={206}
          fetchPriority="high"
          alt={showWordmark ? '' : 'CodeSync AI'}
          aria-hidden={showWordmark}
          className={`${styles.img} object-contain brightness-0 invert`}
          draggable={false}
        />
      </span>
      {showWordmark && (
        <span translate="no" className={styles.text}>
          CodeSync{'\u00A0'}
          <span className="text-emerald-400">AI</span>
        </span>
      )}
    </span>
  );
}
