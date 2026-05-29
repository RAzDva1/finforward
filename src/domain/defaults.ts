import { FinancialCard, IncomeCard, MortgagePrepaymentCard, SalaryIndexationCard, Scenario } from "./types";

export const createId = (prefix: string) =>
  `${prefix}-${Math.random().toString(36).slice(2, 8)}`;

export const monthLabel = (month: number) => {
  const year = Math.floor(month / 12) + 1;
  const monthInYear = (month % 12) + 1;
  return `Y${year} M${monthInYear}`;
};

export const formatMoney = (value: number, currency = "RUB") =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(value);

export const formatNumber = (value: number) =>
  new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 0
  }).format(Number.isFinite(value) ? value : 0);

export const makeCard = (type: FinancialCard["type"], startMonth = 0): FinancialCard => {
  const laneByType: Record<FinancialCard["type"], number> = {
    income: 0,
    expense: 1,
    deposit: 2,
    mortgage: 3,
    purchase: 4,
    mortgagePrepayment: 5,
    salaryIndexation: 0
  };
  const base = {
    id: createId(type),
    type,
    startMonth,
    lane: laneByType[type]
  };

  switch (type) {
    case "income":
      return {
        ...base,
        type,
        name: "Зарплата",
        mode: "duration_months",
        amount: 100000,
        currency: "RUB",
        everyMonths: 1,
        durationMonths: 180,
        sourceMonths: 3,
        percent: 10
      };
    case "expense":
      return {
        ...base,
        type,
        name: "Разовый расход",
        mode: "once",
        amount: 50000,
        currency: "RUB",
        everyMonths: 1,
        durationMonths: 12,
        annualInflationPercent: 7
      };
    case "deposit":
      return {
        ...base,
        type,
        name: "Депозит",
        amount: 300000,
        currency: "RUB",
        annualRatePercent: 12,
        termMonths: 12,
        interestTarget: "capitalized"
      };
    case "mortgage":
      return {
        ...base,
        type,
        name: "Ипотека",
        mortgageKind: "existing",
        paymentMode: "fixed",
        principal: 6000000,
        downPayment: 0,
        currency: "RUB",
        annualRatePercent: 16,
        termMonths: 240
      };
    case "purchase":
      return {
        ...base,
        type,
        name: "Покупка квартиры",
        assetName: "Квартира",
        price: 10000000,
        walletAmount: 2000000,
        mortgageAmount: 8000000,
        currency: "RUB",
        annualRatePercent: 16,
        termMonths: 240,
        annualAssetGrowthPercent: 3
      };
    case "mortgagePrepayment":
      return {
        ...base,
        type,
        name: "Досрочное погашение",
        amount: 100000,
        currency: "RUB",
        mode: "once",
        everyMonths: 1,
        durationMonths: 6,
        strategy: "reduce_term"
      };
    case "salaryIndexation":
      return {
        ...base,
        type,
        name: "Индексация зарплаты",
        annualPercent: 10,
        everyMonths: 12
      };
  }
};

export const makeScenario = (): Scenario => ({
  id: createId("scenario"),
  name: "Baseline",
  currency: "RUB",
  startBalance: 500000,
  horizonMonths: 180,
  cards: [
    makeCard("income", 0),
    makeCard("expense", 0),
    makeCard("deposit", 6),
    makeCard("purchase", 18)
  ]
});

export const cloneScenario = (scenario: Scenario): Scenario => {
  const idMap = new Map(
    scenario.cards.map((card) => [card.id, createId(card.type)] as const)
  );

  return {
    ...scenario,
    id: createId("scenario"),
    name: `${scenario.name} copy`,
    cards: scenario.cards.map((card) =>
      remapCardReferences(
        { ...card, id: idMap.get(card.id) ?? createId(card.type) } as FinancialCard,
        idMap
      )
    )
  };
};

export const normalizeScenarioReferences = (scenarios: Scenario[]) => {
  const allCards = new Map<string, FinancialCard>();
  scenarios.forEach((scenario) => {
    scenario.cards.forEach((card) => allCards.set(card.id, card));
  });

  return scenarios.map((scenario) => {
    const localIds = new Set(scenario.cards.map((card) => card.id));
    const repairReference = (
      ownerId: string,
      refId: string | undefined,
      allowedTypes: FinancialCard["type"][]
    ) => {
      if (!refId || localIds.has(refId)) return refId;

      const original = allCards.get(refId);
      const candidates = scenario.cards.filter(
        (card) => card.id !== ownerId && allowedTypes.includes(card.type)
      );
      const sameCard =
        original &&
        candidates.find((card) => card.type === original.type && card.name === original.name);

      if (sameCard) return sameCard.id;
      return candidates.length === 1 ? candidates[0].id : refId;
    };

    return {
      ...scenario,
      cards: scenario.cards.map((card) => {
        if (card.type === "income") {
          return {
            ...card,
            sourceIncomeId: repairReference(card.id, card.sourceIncomeId, ["income"])
          };
        }
        if (card.type === "salaryIndexation") {
          return {
            ...card,
            targetIncomeId: repairReference(card.id, card.targetIncomeId, ["income"])
          };
        }
        if (card.type === "mortgagePrepayment") {
          return {
            ...card,
            targetDebtId: repairReference(card.id, card.targetDebtId, ["mortgage", "purchase"])
          };
        }
        return card;
      })
    };
  });
};

const remapCardReferences = (
  card: FinancialCard,
  idMap: Map<string, string>
): FinancialCard => {
  if (card.type === "income") {
    return {
      ...card,
      sourceIncomeId: remapOptionalId(card.sourceIncomeId, idMap)
    } satisfies IncomeCard;
  }
  if (card.type === "salaryIndexation") {
    return {
      ...card,
      targetIncomeId: remapOptionalId(card.targetIncomeId, idMap)
    } satisfies SalaryIndexationCard;
  }
  if (card.type === "mortgagePrepayment") {
    return {
      ...card,
      targetDebtId: remapOptionalId(card.targetDebtId, idMap)
    } satisfies MortgagePrepaymentCard;
  }
  return card;
};

const remapOptionalId = (id: string | undefined, idMap: Map<string, string>) =>
  id ? (idMap.get(id) ?? id) : id;
