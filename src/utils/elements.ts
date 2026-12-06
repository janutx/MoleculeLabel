export interface ElementVisualSpec {
  symbol: string;
  name: string;
  color: string;
  radius: number;
}

const ELEMENT_SPECS: Record<string, ElementVisualSpec> = {
  H: { symbol: 'H', name: 'Hydrogen', color: '#F8FAFC', radius: 0.39 },
  C: { symbol: 'C', name: 'Carbon', color: '#4B5563', radius: 0.624 },
  N: { symbol: 'N', name: 'Nitrogen', color: '#3B82F6', radius: 0.598 },
  O: { symbol: 'O', name: 'Oxygen', color: '#EF4444', radius: 0.572 },
  Cl: { symbol: 'Cl', name: 'Chlorine', color: '#22C55E', radius: 0.78 },
  S: { symbol: 'S', name: 'Sulfur', color: '#EAB308', radius: 0.728 },
  P: { symbol: 'P', name: 'Phosphorus', color: '#F97316', radius: 0.702 },
  F: { symbol: 'F', name: 'Fluorine', color: '#14B8A6', radius: 0.546 },
  Br: { symbol: 'Br', name: 'Bromine', color: '#A855F7', radius: 0.832 },
  I: { symbol: 'I', name: 'Iodine', color: '#9333EA', radius: 0.91 },
  Na: { symbol: 'Na', name: 'Sodium', color: '#8B5CF6', radius: 0.858 },
  K: { symbol: 'K', name: 'Potassium', color: '#A78BFA', radius: 0.962 },
  Li: { symbol: 'Li', name: 'Lithium', color: '#EC4899', radius: 0.676 },
  Mg: { symbol: 'Mg', name: 'Magnesium', color: '#10B981', radius: 0.754 },
  Ca: { symbol: 'Ca', name: 'Calcium', color: '#059669', radius: 0.884 },
  Fe: { symbol: 'Fe', name: 'Iron', color: '#D97706', radius: 0.754 },
};

const DEFAULT_ELEMENT: ElementVisualSpec = {
  symbol: 'X',
  name: 'Unknown',
  color: '#94A3B8',
  radius: 0.624,
};

export function getElementSpec(symbol: string): ElementVisualSpec {
  if (!symbol) return DEFAULT_ELEMENT;
  if (ELEMENT_SPECS[symbol]) return ELEMENT_SPECS[symbol];
  const normalized =
    symbol.charAt(0).toUpperCase() + symbol.slice(1).toLowerCase();
  return ELEMENT_SPECS[normalized] ?? { ...DEFAULT_ELEMENT, symbol };
}
