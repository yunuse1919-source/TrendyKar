export type SubscriptionStatus = "TRIAL" | "ACTIVE" | "EXPIRED";

export interface CostDefaults {
  commissionRatePercent: number;
  shippingCost: number;
  packagingCost: number;
  vatRatePercent: number;
  otherCostFixed: number;
  otherCostPercent: number;
}

export interface UserPublic {
  id: string;
  email: string;
  subscriptionStatus: SubscriptionStatus;
  trialEndsAt: string | null;
  subscriptionRenewsAt: string | null;
  createdAt: string;
}

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  subscription_status: SubscriptionStatus;
  trial_ends_at: string | null;
  subscription_renews_at: string | null;
  commission_rate_percent: number;
  shipping_cost: number;
  packaging_cost: number;
  vat_rate_percent: number;
  other_cost_fixed: number;
  other_cost_percent: number;
  created_at: string;
  updated_at: string;
}

export interface AccessResult {
  allowed: boolean;
  reason: string | null;
}

export interface OtherSellerInput {
  name: string;
  price: number;
  rating?: number | null;
  freeShipping?: boolean;
  fastDelivery?: boolean;
}

export interface AnalyzePayload {
  productId?: string | null;
  productUrl: string;
  productName: string;
  salePrice: number;
  brand?: string | null;
  category?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  sellerCount?: number | null;
  otherSellers?: OtherSellerInput[];
  buybox?: { sellerName?: string | null; sellerRating?: number | null } | null;
  productCost: number;
  overrides?: Partial<CostDefaults>;
}

export interface ProfitBreakdown {
  commissionAmount: number;
  shippingCost: number;
  packagingCost: number;
  otherCostFixed: number;
  otherPercentAmount: number;
  vatAmount: number;
  outputVat: number;
  inputVat: number;
}

export interface ProfitResult {
  effectiveSalePrice: number;
  totalCost: number;
  netProfit: number;
  marginPercent: number;
  roiPercent: number;
  breakEvenPrice: number | null;
  breakdown: ProfitBreakdown;
}

export interface SellerSummary {
  sellerCount: number;
  lowestPrice: number | null;
  avgPrice: number | null;
  maxPrice: number | null;
  priceDiff: number | null;
  isCheapest: boolean;
  topSellers: OtherSellerInput[];
}

export interface PriceSuggestion {
  suggestedPrice: number;
  note: string;
}

export interface ScoreResult {
  score: number;
  verdict: string;
  emoji: string;
  reasons: string[];
}

export interface WatchlistItem {
  productId: string;
  productUrl: string;
  productName: string;
  brand: string | null;
  category: string | null;
  imageUrl: string | null;
  salePrice: number | null;
  productCost: number | null;
  netProfit: number | null;
  marginPercent: number | null;
  roiPercent: number | null;
  sellerCount: number | null;
  rating: number | null;
  reviewCount: number | null;
  note: string;
  savedAt: string;
  updatedAt: string;
}
