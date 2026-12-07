import type { ComponentProps } from 'react';
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group';

/** An amount in rupees ("1250.50"). The form keeps the text; convert with parseRupees() when saving. */
export function RupeeInput({ className, ...props }: ComponentProps<'input'>) {
  return (
    <InputGroup className="h-11">
      <InputGroupAddon>
        <InputGroupText>₹</InputGroupText>
      </InputGroupAddon>
      <InputGroupInput inputMode="decimal" autoComplete="off" className={className} {...props} />
    </InputGroup>
  );
}
