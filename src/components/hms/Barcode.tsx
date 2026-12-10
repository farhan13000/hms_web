import JsBarcode from 'jsbarcode';
import { useEffect, useRef } from 'react';

/**
 * A Code 128 barcode drawn as SVG (sharp on any printer). Scanners at the counter read it as typed text, so a
 * scanned card lands in the search box like a typed UHID.
 */
export function Barcode({
  value,
  height = 40,
  width = 1.4,
}: {
  value: string;
  height?: number;
  width?: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    JsBarcode(ref.current, value, { format: 'CODE128', displayValue: false, height, width, margin: 0 });
  }, [value, height, width]);
  return <svg ref={ref} role="img" aria-label={value} />;
}
