import { ScanLine } from 'lucide-react';
import { forwardRef, useId, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export type ScanState = { tone: 'ok' | 'error'; message: ReactNode } | null;

/**
 * A box for a barcode scanner. Scanners type the code like a keyboard and press Enter, so Enter hands the code to
 * `onScan`, the box is cleared and keeps the focus for the next scan. Typing the code by hand works the same way.
 * `state` shows the last result under the box: green when it matched, red (and announced) when it did not.
 */
export const ScanInput = forwardRef<
  HTMLInputElement,
  {
    label: ReactNode;
    placeholder?: string;
    onScan: (code: string) => void;
    state?: ScanState;
    disabled?: boolean;
    autoFocus?: boolean;
    className?: string;
  }
>(function ScanInput({ label, placeholder, onScan, state, disabled, autoFocus, className }, ref) {
  const id = useId();
  const [value, setValue] = useState('');
  return (
    <div className={cn('space-y-1', className)}>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <ScanLine
          className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          ref={ref}
          id={id}
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          aria-invalid={state?.tone === 'error' || undefined}
          aria-describedby={state ? `${id}-state` : undefined}
          className={cn(
            'h-12 pl-10 font-mono text-base',
            state?.tone === 'error' && 'border-red-600 ring-2 ring-red-600/30',
            state?.tone === 'ok' && 'border-emerald-600',
          )}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const code = value.trim();
            setValue('');
            if (code) onScan(code);
          }}
        />
      </div>
      {state && (
        <p
          id={`${id}-state`}
          role={state.tone === 'error' ? 'alert' : 'status'}
          className={cn(
            'text-sm font-medium',
            state.tone === 'error' ? 'rounded-md bg-red-600 px-3 py-2 text-white' : 'text-emerald-700',
          )}
        >
          {state.message}
        </p>
      )}
    </div>
  );
});
