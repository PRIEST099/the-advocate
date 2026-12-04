import type { Pack } from '../types';
import { INSURANCE_HOME_PACK } from './insuranceHome';
import { COMPLAINTS_PACK } from './complaints';

export const PACKS: Readonly<Record<string, Pack>> = {
  [INSURANCE_HOME_PACK.id]: INSURANCE_HOME_PACK,
  [COMPLAINTS_PACK.id]: COMPLAINTS_PACK,
};

export { INSURANCE_HOME_PACK, COMPLAINTS_PACK };
