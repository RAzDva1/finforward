import { describe, expect, it } from "vitest";
import { cloneScenario, makeCard, makeScenario, normalizeScenarioReferences } from "./defaults";
import { runSimulation } from "./simulation";
import { ExpenseCard, IncomeCard, MortgageCard, MortgagePrepaymentCard, Scenario } from "./types";

const scenario = (cards: Scenario["cards"], startBalance = 0): Scenario => ({
  id: "scenario-test",
  name: "Test",
  currency: "RUB",
  startBalance,
  horizonMonths: 24,
  cards
});

describe("runSimulation", () => {
  it("applies monthly income and expense inflation", () => {
    const income = { ...makeCard("income", 0), id: "income", amount: 100000 };
    const expense: ExpenseCard = {
      ...(makeCard("expense", 0) as ExpenseCard),
      id: "expense",
      mode: "forever" as const,
      amount: 50000,
      annualInflationPercent: 10
    };
    const result = runSimulation(scenario([income, expense]));

    expect(result.months[0].wallet).toBe(50000);
    expect(result.months[12].wallet).toBe(645000);
  });

  it("calculates income as percent of another income window", () => {
    const salary = { ...makeCard("income", 0), id: "salary", amount: 100000 };
    const bonus: IncomeCard = {
      ...(makeCard("income", 3) as IncomeCard),
      id: "bonus",
      name: "Quarter bonus",
      mode: "percent_of_income" as const,
      amount: 0,
      sourceIncomeId: "salary",
      sourceMonths: 3,
      percent: 10,
      everyMonths: 3
    };
    const result = runSimulation(scenario([salary, bonus]));

    expect(result.months[3].wallet).toBe(430000);
  });

  it("keeps income references valid when cloning a scenario", () => {
    const salary = { ...makeCard("income", 0), id: "salary", amount: 100000 };
    const bonus: IncomeCard = {
      ...(makeCard("income", 3) as IncomeCard),
      id: "bonus",
      name: "Quarter bonus",
      mode: "percent_of_income",
      amount: 0,
      sourceIncomeId: "salary",
      sourceMonths: 3,
      percent: 10,
      everyMonths: 3
    };
    const original = scenario([salary, bonus]);
    const copy = cloneScenario(original);
    const copiedBonus = copy.cards.find(
      (card): card is IncomeCard => card.type === "income" && card.name === "Quarter bonus"
    );

    expect(copiedBonus?.sourceIncomeId).not.toBe("salary");
    expect(copy.cards.some((card) => card.id === copiedBonus?.sourceIncomeId)).toBe(true);
    expect(runSimulation(copy).months[3].wallet).toBe(430000);
  });

  it("repairs stale cross-scenario income references from saved strategy copies", () => {
    const salary = { ...makeCard("income", 0), id: "salary", amount: 100000 };
    const bonus: IncomeCard = {
      ...(makeCard("income", 3) as IncomeCard),
      id: "bonus",
      name: "Quarter bonus",
      mode: "percent_of_income",
      amount: 0,
      sourceIncomeId: "salary",
      sourceMonths: 3,
      percent: 10,
      everyMonths: 3
    };
    const original = scenario([salary, bonus]);
    const brokenCopy = scenario(
      [
        { ...salary, id: "salary-copy" },
        { ...bonus, id: "bonus-copy", sourceIncomeId: "salary" }
      ],
      0
    );
    const normalized = normalizeScenarioReferences([original, brokenCopy])[1];

    expect((normalized.cards[1] as IncomeCard).sourceIncomeId).toBe("salary-copy");
    expect(runSimulation(normalized).months[3].wallet).toBe(430000);
  });

  it("capitalizes deposit interest and returns it at maturity", () => {
    const deposit = {
      ...makeCard("deposit", 0),
      id: "deposit",
      amount: 120000,
      annualRatePercent: 12,
      termMonths: 12,
      interestTarget: "capitalized" as const
    };
    const result = runSimulation(scenario([deposit], 120000));

    expect(result.months[0].wallet).toBe(0);
    expect(result.months[11].deposits).toBeGreaterThan(133000);
    expect(result.months[12].wallet).toBeGreaterThan(133000);
  });

  it("marks a cash gap when wallet and deposits are insufficient", () => {
    const expense = { ...makeCard("expense", 0), id: "expense", amount: 100000 };
    const result = runSimulation(scenario([expense], 10000));

    expect(result.hasCashGap).toBe(true);
    expect(result.months[0].wallet).toBe(-90000);
  });

  it("creates asset and debt from a purchase", () => {
    const purchase = {
      ...makeCard("purchase", 0),
      id: "purchase",
      price: 10000000,
      walletAmount: 2000000,
      mortgageAmount: 8000000,
      termMonths: 240
    };
    const result = runSimulation(scenario([purchase], 2500000));

    expect(result.months[0].assets).toBe(10000000);
    expect(result.months[1].debts).toBeLessThan(8000000);
    expect(result.months[0].netWorth).toBeGreaterThan(2000000);
  });

  it("reduces mortgage debt with prepayment", () => {
    const mortgage = {
      ...makeCard("mortgage", 0),
      id: "mortgage",
      principal: 1000000,
      annualRatePercent: 12,
      termMonths: 24
    };
    const prepayment = {
      ...makeCard("mortgagePrepayment", 1),
      id: "prepayment",
      targetDebtId: "mortgage",
      amount: 100000,
      strategy: "reduce_term" as const
    };
    const withoutPrepayment = runSimulation(scenario([mortgage], 2000000));
    const withPrepayment = runSimulation(scenario([mortgage, prepayment], 2000000));

    expect(withPrepayment.months[1].debts).toBeLessThan(withoutPrepayment.months[1].debts);
  });

  it("applies mortgage prepayment for a fixed number of months", () => {
    const mortgage = {
      ...makeCard("mortgage", 0),
      id: "mortgage",
      principal: 1000000,
      annualRatePercent: 12,
      termMonths: 24
    };
    const prepayment: MortgagePrepaymentCard = {
      ...(makeCard("mortgagePrepayment", 1) as MortgagePrepaymentCard),
      id: "prepayment",
      targetDebtId: "mortgage",
      mode: "duration_months",
      durationMonths: 3,
      amount: 50000
    };
    const result = runSimulation(scenario([mortgage, prepayment], 2000000));
    const prepaymentMonths = result.months
      .filter((month) =>
        month.events.some(
          (event) =>
            event.cardId === "prepayment" &&
            event.kind === "debt" &&
            event.label.startsWith("Досрочное погашение")
        )
      )
      .map((month) => month.month);

    expect(prepaymentMonths).toEqual([1, 2, 3]);
  });

  it("supports an existing mortgage without requiring principal in wallet", () => {
    const mortgage = {
      ...makeCard("mortgage", 0),
      id: "existing-mortgage",
      mortgageKind: "existing" as const,
      paymentMode: "fixed" as const,
      principal: 6000000,
      annualRatePercent: 10,
      termMonths: 180,
      monthlyPayment: 65000
    };
    const result = runSimulation(scenario([mortgage], 100000));

    expect(result.months[0].debts).toBeGreaterThan(5900000);
    expect(result.months[0].wallet).toBe(35000);
    expect(result.months[0].cashGap).toBe(0);
  });

  it("closes a mortgage after the configured remaining term", () => {
    const mortgage: MortgageCard = {
      ...(makeCard("mortgage", 0) as MortgageCard),
      id: "two-year-mortgage",
      mortgageKind: "existing",
      paymentMode: "auto",
      principal: 1000000,
      annualRatePercent: 10,
      termMonths: 24
    };
    const result = runSimulation(scenario([mortgage], 2000000));

    expect(result.months[23].activeDebts.some((debt) => debt.id === mortgage.id)).toBe(false);
    expect(result.months[23].debts).toBe(0);
  });

  it("creates a new mortgage from property price and down payment", () => {
    const mortgage: MortgageCard = {
      ...(makeCard("mortgage", 0) as MortgageCard),
      id: "new-mortgage",
      mortgageKind: "new",
      paymentMode: "auto",
      principal: 10000000,
      downPayment: 2000000,
      annualRatePercent: 10,
      termMonths: 120
    };
    const result = runSimulation(scenario([mortgage], 2500000));

    expect(result.months[0].assets).toBe(10000000);
    expect(result.months[0].debts).toBeLessThan(8000000);
    expect(result.months[0].wallet).toBeLessThan(500000);
    expect(result.months[0].cashGap).toBe(0);
  });

  it("stops recurring prepayments after the mortgage is paid off", () => {
    const mortgage = {
      ...makeCard("mortgage", 0),
      id: "short-mortgage",
      mortgageKind: "existing" as const,
      principal: 100000,
      annualRatePercent: 0,
      termMonths: 120,
      monthlyPayment: 1000
    };
    const prepayment: MortgagePrepaymentCard = {
      ...(makeCard("mortgagePrepayment", 0) as MortgagePrepaymentCard),
      id: "monthly-prepayment",
      targetDebtId: "short-mortgage",
      mode: "until_mortgage_end" as const,
      amount: 50000,
      everyMonths: 1
    };
    const result = runSimulation(scenario([mortgage, prepayment], 200000));

    expect(result.months[1].debts).toBe(0);
    expect(result.months[2].wallet).toBe(result.months[1].wallet);
  });

  it("does not make a fixed-payment mortgage close earlier only because the rate is higher", () => {
    const makeMortgage = (annualRatePercent: number): MortgageCard => ({
      ...(makeCard("mortgage", 0) as MortgageCard),
      id: "fixed-mortgage",
      mortgageKind: "existing",
      paymentMode: "fixed",
      principal: 1000000,
      annualRatePercent,
      termMonths: 60,
      monthlyPayment: 50000
    });
    const prepayment: MortgagePrepaymentCard = {
      ...(makeCard("mortgagePrepayment", 0) as MortgagePrepaymentCard),
      id: "monthly-prepayment",
      targetDebtId: "fixed-mortgage",
      mode: "until_mortgage_end",
      amount: 25000,
      everyMonths: 1
    };
    const lowRate = runSimulation(scenario([makeMortgage(10), prepayment], 3000000));
    const highRate = runSimulation(scenario([makeMortgage(20), prepayment], 3000000));
    const lastDebtMonth = (result: ReturnType<typeof runSimulation>) =>
      result.months.reduce(
        (lastMonth, month) => (month.debts > 0 ? month.month : lastMonth),
        -1
      );

    expect(lastDebtMonth(highRate)).toBeGreaterThanOrEqual(lastDebtMonth(lowRate));
  });
});
