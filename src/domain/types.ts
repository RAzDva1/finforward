export type Currency = "RUB" | "USD" | "EUR";

export type CardType =
  | "income"
  | "expense"
  | "deposit"
  | "mortgage"
  | "purchase"
  | "mortgagePrepayment"
  | "salaryIndexation";

export interface Scenario {
  id: string;
  name: string;
  currency: Currency;
  startBalance: number;
  horizonMonths: number;
  cards: FinancialCard[];
}

export interface BaseCard {
  id: string;
  type: CardType;
  name: string;
  startMonth: number;
  lane: number;
}

export type IncomeMode =
  | "once"
  | "every_n_months"
  | "duration_months"
  | "percent_of_income"
  | "annual_bonus";

export interface IncomeCard extends BaseCard {
  type: "income";
  mode: IncomeMode;
  amount: number;
  currency: Currency;
  everyMonths: number;
  durationMonths: number;
  sourceIncomeId?: string;
  sourceMonths: number;
  percent: number;
  endMonth?: number;
}

export type ExpenseMode = "once" | "every_n_months" | "duration_months" | "forever";

export interface ExpenseCard extends BaseCard {
  type: "expense";
  mode: ExpenseMode;
  amount: number;
  currency: Currency;
  everyMonths: number;
  durationMonths: number;
  annualInflationPercent: number;
  endMonth?: number;
}

export interface DepositCard extends BaseCard {
  type: "deposit";
  amount: number;
  currency: Currency;
  annualRatePercent: number;
  termMonths: number;
  interestTarget: "capitalized" | "wallet";
}

export interface MortgageCard extends BaseCard {
  type: "mortgage";
  mortgageKind: "new" | "existing";
  paymentMode?: "fixed" | "auto";
  principal: number;
  downPayment?: number;
  currency: Currency;
  annualRatePercent: number;
  termMonths: number;
  monthlyPayment?: number;
}

export interface PurchaseCard extends BaseCard {
  type: "purchase";
  assetName: string;
  price: number;
  walletAmount: number;
  mortgageAmount: number;
  currency: Currency;
  annualRatePercent: number;
  termMonths: number;
  annualAssetGrowthPercent: number;
}

export interface MortgagePrepaymentCard extends BaseCard {
  type: "mortgagePrepayment";
  targetDebtId?: string;
  amount: number;
  currency: Currency;
  mode: "once" | "every_n_months" | "duration_months" | "until_mortgage_end";
  everyMonths: number;
  durationMonths: number;
  strategy: "reduce_term" | "reduce_payment";
  endMonth?: number;
}

export interface SalaryIndexationCard extends BaseCard {
  type: "salaryIndexation";
  targetIncomeId?: string;
  annualPercent: number;
  everyMonths: number;
}

export type FinancialCard =
  | IncomeCard
  | ExpenseCard
  | DepositCard
  | MortgageCard
  | PurchaseCard
  | MortgagePrepaymentCard
  | SalaryIndexationCard;

export interface DepositState {
  id: string;
  sourceCardId: string;
  name: string;
  balance: number;
  annualRatePercent: number;
  endMonth: number;
  interestTarget: "capitalized" | "wallet";
}

export interface DebtState {
  id: string;
  sourceCardId: string;
  name: string;
  remaining: number;
  annualRatePercent: number;
  remainingTermMonths: number;
  payment: number;
}

export interface AssetState {
  id: string;
  sourceCardId: string;
  name: string;
  value: number;
  annualGrowthPercent: number;
}

export interface SimulationEvent {
  cardId: string;
  debtId?: string;
  label: string;
  amount: number;
  kind: "income" | "expense" | "deposit" | "debt" | "asset" | "warning";
}

export interface SimulationMonth {
  month: number;
  wallet: number;
  deposits: number;
  assets: number;
  debts: number;
  netWorth: number;
  cashGap: number;
  capitalGain: number;
  events: SimulationEvent[];
  activeDeposits: DepositState[];
  activeDebts: DebtState[];
  activeAssets: AssetState[];
}

export interface SimulationResult {
  months: SimulationMonth[];
  final: SimulationMonth;
  hasCashGap: boolean;
}
