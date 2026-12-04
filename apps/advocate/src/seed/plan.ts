// The full "Set up demo" plan: the M2 terms steps, then the claims steps (M4/M5).
import { CLAIMS_STEPS } from './claimsSteps';
import { TERMS_PLAN, type SeedStep } from './steps';

export const SEED_PLAN: readonly SeedStep[] = [...TERMS_PLAN, ...CLAIMS_STEPS];
