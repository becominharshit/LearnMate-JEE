export type BillingTier = 'free' | 'pro' | 'institute';
export type BillingCurrency = 'INR' | 'USD' | 'GBP' | 'EUR' | 'AED';

export const CURRENCY_RATE_FROM_INR: Record<BillingCurrency, { factor: number; symbol: string }> = {
  INR: { factor: 1, symbol: '₹' },
  USD: { factor: 0.012, symbol: '$' },
  GBP: { factor: 0.0095, symbol: '£' },
  EUR: { factor: 0.011, symbol: '€' },
  AED: { factor: 0.044, symbol: 'AED ' },
};

export function convertInrToCurrency(
  amountInr: number,
  currency: BillingCurrency
): number {
  if (currency === 'INR') return amountInr;
  const factor = CURRENCY_RATE_FROM_INR[currency]?.factor || 0.012;
  return Number((amountInr * factor).toFixed(2));
}

export interface CommercialPlanSpec {
  planId: 'free' | 'pro_aspirant' | 'institute_cohort';
  tier: BillingTier;
  name: string;
  monthlyPriceInr: number;
  annualPriceInr: number;
  aiRequestsPerDay: number;
  aiTokensPerDay: number;
  highlights: string[];
}

export const COMMERCIAL_PLANS_CATALOG: CommercialPlanSpec[] = [
  {
    planId: 'free',
    tier: 'free',
    name: 'Free Aspirant',
    monthlyPriceInr: 0,
    annualPriceInr: 0,
    aiRequestsPerDay: 25,
    aiTokensPerDay: 25_000,
    highlights: [
      '25 AI tutor & document scans per day',
      'Up to 5 saved study materials',
      'Official 58-chapter JEE/NEET/BITSAT PYQ explorer',
      'Mistake Book + SM-2 Spaced Repetition',
    ],
  },
  {
    planId: 'pro_aspirant',
    tier: 'pro',
    name: 'Pro Aspirant Pass',
    monthlyPriceInr: 499,
    annualPriceInr: 2999,
    aiRequestsPerDay: 500,
    aiTokensPerDay: 500_000,
    highlights: [
      '500 AI Tutor, Vision OCR & Socratic requests/day',
      'Unlimited proctored CBT mocks & 60+ page PDFs',
      'Live Voice Tutor & 2D/3D Concept Studio',
      'Cloud Storage cross-device sync',
    ],
  },
  {
    planId: 'institute_cohort',
    tier: 'institute',
    name: 'Institute Cohort Seat',
    monthlyPriceInr: 1499,
    annualPriceInr: 11999,
    aiRequestsPerDay: 2500,
    aiTokensPerDay: 2_500_000,
    highlights: [
      '2,500 AI requests/day per seat + batch tests',
      'Dedicated faculty question provenance audit queue',
      'Multi-device institutional sync & SLA support',
    ],
  },
];

export function getPlanByTier(tier: BillingTier): CommercialPlanSpec {
  return COMMERCIAL_PLANS_CATALOG.find((p) => p.tier === tier) || COMMERCIAL_PLANS_CATALOG[0];
}
