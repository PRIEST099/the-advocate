// Filled in at build time by scripts/web-demo.mjs from evaluation/{fos,fos2,fos3}/RESULTS.json and selection.json.
declare module 'sealed-cases' {
  export interface SealedCase {
    round: 1 | 2 | 3;
    drn: string;
    url: string;
    product: string;
    decided: string;
    group: 'A' | 'B' | 'C';
    overturned: boolean;
    reason: string;
    score: number;
    flagged: boolean;
    outcome: 'TP' | 'FP' | 'FN' | 'TN';
    args: string[];
    note?: string;
  }
  export const SEALED_CASES: SealedCase[];
}
