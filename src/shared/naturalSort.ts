const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

/** Ordem natural: "som2" vem antes de "som10". */
export function naturalCompare(a: string, b: string): number {
  return collator.compare(a, b);
}
