import {
  AssetState,
  DebtState,
  DepositState,
  ExpenseCard,
  FinancialCard,
  IncomeCard,
  MortgagePrepaymentCard,
  Scenario,
  SimulationEvent,
  SimulationMonth,
  SimulationResult
} from "./types";

const roundMoney = (value: number) => Math.round(value * 100) / 100;

export const annuityPayment = (
  principal: number,
  annualRatePercent: number,
  termMonths: number
) => {
  if (principal <= 0 || termMonths <= 0) return 0;
  const monthlyRate = annualRatePercent / 100 / 12;
  if (monthlyRate === 0) return principal / termMonths;
  return (
    (principal * monthlyRate * Math.pow(1 + monthlyRate, termMonths)) /
    (Math.pow(1 + monthlyRate, termMonths) - 1)
  );
};

const termForPayment = (
  principal: number,
  annualRatePercent: number,
  payment: number
) => {
  const monthlyRate = annualRatePercent / 100 / 12;
  if (principal <= 0) return 0;
  if (monthlyRate === 0) return Math.ceil(principal / Math.max(payment, 1));
  if (payment <= principal * monthlyRate) return 999;
  return Math.ceil(
    -Math.log(1 - (principal * monthlyRate) / payment) / Math.log(1 + monthlyRate)
  );
};

const isWithinRange = (month: number, start: number, end?: number) =>
  month >= start && (end === undefined || month <= end);

const cadenceHits = (
  month: number,
  start: number,
  mode: string,
  everyMonths: number,
  durationMonths: number,
  endMonth?: number
) => {
  if (month < start) return false;
  if (endMonth !== undefined && month > endMonth) return false;
  if (mode === "once") return month === start;
  if (mode === "forever") return true;
  if (mode === "duration_months") return month < start + durationMonths;
  return (month - start) % Math.max(everyMonths, 1) === 0;
};

const salaryIndexMultiplier = (
  cards: FinancialCard[],
  incomeId: string,
  month: number
) => {
  return cards.reduce((multiplier, card) => {
    if (card.type !== "salaryIndexation") return multiplier;
    if (card.targetIncomeId !== incomeId || month < card.startMonth) return multiplier;
    const step = Math.max(card.everyMonths, 1);
    const times = Math.floor((month - card.startMonth) / step) + 1;
    return multiplier * Math.pow(1 + card.annualPercent / 100, times);
  }, 1);
};

const fixedIncomeAtMonth = (
  scenario: Scenario,
  income: IncomeCard,
  month: number
) => {
  const multiplier = salaryIndexMultiplier(scenario.cards, income.id, month);
  if (income.mode === "once") {
    return month === income.startMonth ? income.amount * multiplier : 0;
  }
  if (income.mode === "duration_months") {
    return month >= income.startMonth && month < income.startMonth + income.durationMonths
      ? income.amount * multiplier
      : 0;
  }
  if (income.mode === "every_n_months") {
    return cadenceHits(
      month,
      income.startMonth,
      income.mode,
      income.everyMonths,
      income.durationMonths,
      income.endMonth
    )
      ? income.amount * multiplier
      : 0;
  }
  return 0;
};

export const incomeAmountAtMonth = (
  scenario: Scenario,
  income: IncomeCard,
  month: number
) => {
  if (income.mode !== "percent_of_income" && income.mode !== "annual_bonus") {
    return fixedIncomeAtMonth(scenario, income, month);
  }

  if (
    !cadenceHits(
      month,
      income.startMonth,
      "every_n_months",
      income.everyMonths,
      income.durationMonths,
      income.endMonth
    )
  ) {
    return 0;
  }

  const source = scenario.cards.find(
    (card): card is IncomeCard =>
      card.type === "income" && card.id === income.sourceIncomeId
  );
  if (!source) return 0;

  const window = Math.max(income.sourceMonths, 1);
  let sourceTotal = 0;
  for (let offset = 1; offset <= window; offset += 1) {
    sourceTotal += fixedIncomeAtMonth(scenario, source, month - offset);
  }
  return sourceTotal * (income.percent / 100);
};

const expenseAmountAtMonth = (expense: ExpenseCard, month: number) => {
  if (
    !cadenceHits(
      month,
      expense.startMonth,
      expense.mode,
      expense.everyMonths,
      expense.durationMonths,
      expense.endMonth
    )
  ) {
    return 0;
  }
  const yearsElapsed = Math.floor(Math.max(month - expense.startMonth, 0) / 12);
  return expense.amount * Math.pow(1 + expense.annualInflationPercent / 100, yearsElapsed);
};

const cloneDeposits = (deposits: DepositState[]) =>
  deposits.map((deposit) => ({ ...deposit }));

const cloneDebts = (debts: DebtState[]) => debts.map((debt) => ({ ...debt }));

const cloneAssets = (assets: AssetState[]) => assets.map((asset) => ({ ...asset }));

export function runSimulation(scenario: Scenario): SimulationResult {
  let wallet = scenario.startBalance;
  let currentMonthCashGap = 0;
  const deposits: DepositState[] = [];
  const debts: DebtState[] = [];
  const assets: AssetState[] = [];
  const months: SimulationMonth[] = [];

  const eventsFor = (events: SimulationEvent[], event: SimulationEvent) => {
    events.push({ ...event, amount: roundMoney(event.amount) });
  };

  const withdraw = (amount: number, events: SimulationEvent[], cardId: string, label: string) => {
    let remaining = amount;
    const fromWallet = Math.min(wallet, remaining);
    wallet -= fromWallet;
    remaining -= fromWallet;

    deposits
      .sort((a, b) => a.annualRatePercent - b.annualRatePercent || a.endMonth - b.endMonth)
      .forEach((deposit) => {
        if (remaining <= 0) return;
        const take = Math.min(deposit.balance, remaining);
        deposit.balance -= take;
        remaining -= take;
      });

    if (remaining > 0) {
      wallet -= remaining;
      currentMonthCashGap += remaining;
      eventsFor(events, {
        cardId,
        label: `${label}: нехватка средств`,
        amount: remaining,
        kind: "warning"
      });
    }
  };

  for (let month = 0; month < scenario.horizonMonths; month += 1) {
    const events: SimulationEvent[] = [];
    currentMonthCashGap = 0;
    let capitalGain = 0;

    scenario.cards.forEach((card) => {
      if (card.type !== "income") return;
      const amount = incomeAmountAtMonth(scenario, card, month);
      if (amount <= 0) return;
      wallet += amount;
      eventsFor(events, { cardId: card.id, label: card.name, amount, kind: "income" });
    });

    deposits.forEach((deposit) => {
      if (month >= deposit.endMonth || deposit.balance <= 0) return;
      const interest = deposit.balance * (deposit.annualRatePercent / 100 / 12);
      if (deposit.interestTarget === "capitalized") {
        deposit.balance += interest;
      } else {
        wallet += interest;
      }
      capitalGain += interest;
      eventsFor(events, {
        cardId: deposit.sourceCardId,
        label: `Проценты: ${deposit.name}`,
        amount: interest,
        kind: "deposit"
      });
    });

    assets.forEach((asset) => {
      asset.value *= 1 + asset.annualGrowthPercent / 100 / 12;
    });

    scenario.cards.forEach((card) => {
      if (card.type === "mortgage" && card.startMonth === month) {
        const paymentMode =
          card.paymentMode ?? (card.mortgageKind === "existing" ? "fixed" : "auto");
        const debtPrincipal =
          card.mortgageKind === "new"
            ? Math.max(card.principal - (card.downPayment ?? 0), 0)
            : card.principal;
        const payment =
          paymentMode === "fixed" && card.monthlyPayment && card.monthlyPayment > 0
            ? card.monthlyPayment
            : annuityPayment(debtPrincipal, card.annualRatePercent, card.termMonths);
        if (card.mortgageKind === "new") {
          const downPayment = Math.min(card.downPayment ?? 0, card.principal);
          withdraw(downPayment, events, card.id, `Первоначальный взнос: ${card.name}`);
          if (downPayment > 0) {
            eventsFor(events, {
              cardId: card.id,
              label: `Первоначальный взнос: ${card.name}`,
              amount: downPayment,
              kind: "expense"
            });
          }
          assets.push({
            id: card.id,
            sourceCardId: card.id,
            name: card.name,
            value: card.principal,
            annualGrowthPercent: 0
          });
          eventsFor(events, {
            cardId: card.id,
            label: `Актив: ${card.name}`,
            amount: card.principal,
            kind: "asset"
          });
        }
        if (debtPrincipal <= 0) return;
        debts.push({
          id: card.id,
          sourceCardId: card.id,
          name: card.name,
          remaining: debtPrincipal,
          annualRatePercent: card.annualRatePercent,
          remainingTermMonths: card.termMonths,
          payment
        });
        eventsFor(events, {
          cardId: card.id,
          debtId: card.id,
          label: `${card.mortgageKind === "new" ? "Новая" : "Текущая"} ипотека: ${card.name}`,
          amount: debtPrincipal,
          kind: "debt"
        });
      }
    });

    debts.forEach((debt) => {
      if (debt.remaining <= 0 || debt.remainingTermMonths <= 0) return;
      const monthlyRate = debt.annualRatePercent / 100 / 12;
      const interest = debt.remaining * monthlyRate;
      const payment =
        debt.remainingTermMonths <= 1
          ? debt.remaining + interest
          : Math.min(debt.payment, debt.remaining + interest);
      withdraw(payment, events, debt.sourceCardId, `Платеж: ${debt.name}`);
      debt.remaining = Math.max(debt.remaining + interest - payment, 0);
      debt.remainingTermMonths -= 1;
      eventsFor(events, {
        cardId: debt.sourceCardId,
        debtId: debt.id,
        label: `Платеж: ${debt.name}`,
        amount: payment,
        kind: "debt"
      });
    });

    scenario.cards.forEach((card) => {
      if (card.type !== "expense") return;
      const amount = expenseAmountAtMonth(card, month);
      if (amount <= 0) return;
      withdraw(amount, events, card.id, card.name);
      eventsFor(events, { cardId: card.id, label: card.name, amount, kind: "expense" });
    });

    scenario.cards.forEach((card) => {
      if (card.type === "purchase" && card.startMonth === month) {
        withdraw(card.walletAmount, events, card.id, `Покупка: ${card.assetName}`);
        if (card.walletAmount > 0) {
          eventsFor(events, {
            cardId: card.id,
            label: `Покупка: ${card.assetName}`,
            amount: card.walletAmount,
            kind: "expense"
          });
        }
        assets.push({
          id: card.id,
          sourceCardId: card.id,
          name: card.assetName,
          value: card.price,
          annualGrowthPercent: card.annualAssetGrowthPercent
        });
        eventsFor(events, {
          cardId: card.id,
          label: `Актив: ${card.assetName}`,
          amount: card.price,
          kind: "asset"
        });

        if (card.mortgageAmount > 0) {
          debts.push({
            id: card.id,
            sourceCardId: card.id,
            name: `Ипотека: ${card.assetName}`,
            remaining: card.mortgageAmount,
            annualRatePercent: card.annualRatePercent,
            remainingTermMonths: card.termMonths,
            payment: annuityPayment(
              card.mortgageAmount,
              card.annualRatePercent,
              card.termMonths
            )
          });
          eventsFor(events, {
            cardId: card.id,
            debtId: card.id,
            label: `Долг: ${card.assetName}`,
            amount: card.mortgageAmount,
            kind: "debt"
          });
        }
      }

      if (card.type === "deposit" && card.startMonth === month) {
        const amount = Math.min(card.amount, Math.max(wallet, 0));
        wallet -= amount;
        deposits.push({
          id: card.id,
          sourceCardId: card.id,
          name: card.name,
          balance: amount,
          annualRatePercent: card.annualRatePercent,
          endMonth: month + card.termMonths,
          interestTarget: card.interestTarget
        });
        eventsFor(events, {
          cardId: card.id,
          label: `Открыт депозит: ${card.name}`,
          amount,
          kind: "deposit"
        });
      }

      if (card.type === "mortgagePrepayment") {
        applyPrepayment(card, month, debts, withdraw, events);
      }
    });

    deposits
      .filter((deposit) => month >= deposit.endMonth && deposit.balance > 0)
      .forEach((deposit) => {
        wallet += deposit.balance;
        eventsFor(events, {
          cardId: deposit.sourceCardId,
          label: `Закрыт депозит: ${deposit.name}`,
          amount: deposit.balance,
          kind: "deposit"
        });
        deposit.balance = 0;
      });

    const activeDeposits = deposits.filter((deposit) => deposit.balance > 0);
    const activeDebts = debts.filter((debt) => debt.remaining > 0);
    const activeAssets = assets.filter((asset) => asset.value > 0);
    const depositsTotal = activeDeposits.reduce((sum, item) => sum + item.balance, 0);
    const debtsTotal = activeDebts.reduce((sum, item) => sum + item.remaining, 0);
    const assetsTotal = activeAssets.reduce((sum, item) => sum + item.value, 0);
    months.push({
      month,
      wallet: roundMoney(wallet),
      deposits: roundMoney(depositsTotal),
      assets: roundMoney(assetsTotal),
      debts: roundMoney(debtsTotal),
      netWorth: roundMoney(wallet + depositsTotal + assetsTotal - debtsTotal),
      cashGap: roundMoney(currentMonthCashGap),
      capitalGain: roundMoney(capitalGain),
      events,
      activeDeposits: cloneDeposits(activeDeposits),
      activeDebts: cloneDebts(activeDebts),
      activeAssets: cloneAssets(activeAssets)
    });
  }

  return {
    months,
    final: months[months.length - 1],
    hasCashGap: months.some((month) => month.cashGap > 0 || month.wallet < 0)
  };
}

function applyPrepayment(
  card: MortgagePrepaymentCard,
  month: number,
  debts: DebtState[],
  withdraw: (
    amount: number,
    events: SimulationEvent[],
    cardId: string,
    label: string
  ) => void,
  events: SimulationEvent[]
) {
  const target = debts.find((debt) => {
    if (debt.remaining <= 0) return false;
    return card.targetDebtId ? debt.id === card.targetDebtId : true;
  });
  if (!target) return;
  const shouldPay =
    card.mode === "until_mortgage_end"
      ? month >= card.startMonth && isWithinRange(month, card.startMonth, card.endMonth)
      : cadenceHits(
          month,
          card.startMonth,
          card.mode,
          card.everyMonths,
          card.durationMonths,
          card.endMonth
        );
  if (!shouldPay) return;

  const amount = Math.min(card.amount, target.remaining);
  if (amount <= 0) return;
  withdraw(amount, events, card.id, `Досрочное погашение: ${target.name}`);
  target.remaining = Math.max(target.remaining - amount, 0);
  if (card.strategy === "reduce_payment") {
    target.payment = annuityPayment(
      target.remaining,
      target.annualRatePercent,
      Math.max(target.remainingTermMonths, 1)
    );
  } else {
    target.remainingTermMonths = termForPayment(
      target.remaining,
      target.annualRatePercent,
      target.payment
    );
  }
  events.push({
    cardId: card.id,
    debtId: target.id,
    label: `Досрочное погашение: ${target.name}`,
    amount: roundMoney(amount),
    kind: "debt"
  });
}
