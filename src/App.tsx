import {
  ArrowDownToLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  LineChart,
  Plus,
  Trash2,
  Upload
} from "lucide-react";
import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  cloneScenario,
  formatMoney,
  formatNumber,
  makeCard,
  makeScenario,
  monthLabel,
  normalizeScenarioReferences
} from "./domain/defaults";
import { annuityPayment, incomeAmountAtMonth, runSimulation } from "./domain/simulation";
import {
  ExpenseCard,
  FinancialCard,
  IncomeCard,
  MortgageCard,
  MortgagePrepaymentCard,
  PurchaseCard,
  Scenario
} from "./domain/types";

const STORAGE_KEY = "finforward.scenarios.v1";
const ROW_HEIGHT = 72;
const HEADER_HEIGHT = 52;
const SUMMARY_ROWS = [
  { id: "income", label: "+ Приход" },
  { id: "gain", label: "+ Прирост" },
  { id: "expense", label: "- Расход" },
  { id: "liquid", label: "Ликвидно" }
] as const;
const ZOOM_LEVELS = [
  { label: "25%", width: 42 },
  { label: "50%", width: 56 },
  { label: "75%", width: 72 },
  { label: "100%", width: 92 }
] as const;
const LANE_GROUPS = [
  { id: "income", label: "Доходы", types: ["income", "salaryIndexation"] },
  { id: "expense", label: "Расходы", types: ["expense"] },
  { id: "deposit", label: "Депозиты", types: ["deposit"] },
  { id: "mortgage", label: "Ипотека", types: ["mortgage"] },
  { id: "purchase", label: "Покупки", types: ["purchase"] },
  { id: "prepayment", label: "Досрочно", types: ["mortgagePrepayment"] }
] as const;

type LaneGroupId = (typeof LANE_GROUPS)[number]["id"];

const CARD_LABELS: Record<FinancialCard["type"], string> = {
  income: "Доход",
  expense: "Расход",
  deposit: "Депозит",
  mortgage: "Ипотека",
  purchase: "Покупка",
  mortgagePrepayment: "Погашение",
  salaryIndexation: "Индексация"
};

type MortgageStats = {
  debtId: string;
  principal: number;
  downPayment: number;
  regularPayments: number;
  prepayments: number;
  totalPaid: number;
  interestOverpayment: number;
  paidMonths: number;
  plannedMonths: number;
  savedMonths: number;
  remainingDebt: number;
  closed: boolean;
};

const timelineDateParts = (monthOffset: number) => {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + monthOffset);
  const month = new Intl.DateTimeFormat("ru-RU", { month: "short" })
    .format(date)
    .replace(".", "");

  return {
    month,
    year: String(date.getFullYear())
  };
};

const isTimelineYearStart = (monthOffset: number) => {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + monthOffset);
  return monthOffset === 0 || date.getMonth() === 0;
};

const loadScenarios = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [makeScenario()];
    const parsed = JSON.parse(raw) as Scenario[];
    return parsed.length ? normalizeScenarioReferences(parsed) : [makeScenario()];
  } catch {
    return [makeScenario()];
  }
};

export function App() {
  const [scenarios, setScenarios] = useState<Scenario[]>(loadScenarios);
  const [activeScenarioId, setActiveScenarioId] = useState(scenarios[0].id);
  const [selectedCardId, setSelectedCardId] = useState<string | undefined>(
    scenarios[0].cards[0]?.id
  );
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [isEditorOpen, setIsEditorOpen] = useState(true);
  const [zoomIndex, setZoomIndex] = useState(3);
  const [deleteScenarioArmed, setDeleteScenarioArmed] = useState(false);
  const [visibleStartMonth, setVisibleStartMonth] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeScenario = scenarios.find((scenario) => scenario.id === activeScenarioId) ?? scenarios[0];
  const selectedCard = activeScenario.cards.find((card) => card.id === selectedCardId);
  const result = useMemo(() => runSimulation(activeScenario), [activeScenario]);
  const mortgageStats = useMemo(
    () => buildMortgageStats(activeScenario, result.months),
    [activeScenario, result.months]
  );

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(scenarios));
  }, [scenarios]);

  useEffect(() => {
    const normalized = normalizeScenarioReferences(scenarios);
    if (JSON.stringify(normalized) !== JSON.stringify(scenarios)) {
      setScenarios(normalized);
    }
  }, [scenarios]);

  const updateScenario = (patch: Partial<Scenario>) => {
    setScenarios((items) =>
      items.map((scenario) =>
        scenario.id === activeScenario.id ? { ...scenario, ...patch } : scenario
      )
    );
  };

  const updateCard = (cardId: string, patch: Partial<FinancialCard>) => {
    setScenarios((items) =>
      items.map((scenario) =>
        scenario.id !== activeScenario.id
          ? scenario
          : {
              ...scenario,
              cards: scenario.cards.map((card) =>
                card.id === cardId ? ({ ...card, ...patch } as FinancialCard) : card
              )
            }
      )
    );
  };

  const addCard = (type: FinancialCard["type"]) => {
    const startMonth = Math.max(
      0,
      Math.min(activeScenario.horizonMonths - 1, visibleStartMonth)
    );
    const card = makeCard(type, startMonth);
    setSelectedCardId(card.id);
    setIsEditorOpen(true);
    updateScenario({ cards: [...activeScenario.cards, card] });
  };

  const selectCard = (cardId: string) => {
    setSelectedCardId(cardId);
    setIsEditorOpen(true);
  };

  const duplicateScenario = () => {
    const copy = cloneScenario(activeScenario);
    setScenarios((items) => [...items, copy]);
    setActiveScenarioId(copy.id);
    setSelectedCardId(copy.cards[0]?.id);
    setDeleteScenarioArmed(false);
  };

  const deleteActiveScenario = () => {
    if (scenarios.length <= 1) return;
    if (!deleteScenarioArmed) {
      setDeleteScenarioArmed(true);
      return;
    }

    const nextScenarios = scenarios.filter((scenario) => scenario.id !== activeScenario.id);
    const nextActive = nextScenarios[0];
    setScenarios(nextScenarios);
    setActiveScenarioId(nextActive.id);
    setSelectedCardId(nextActive.cards[0]?.id);
    setDeleteScenarioArmed(false);
  };

  const deleteCard = (cardId: string) => {
    const nextCards = activeScenario.cards.filter((card) => card.id !== cardId);
    updateScenario({ cards: nextCards });
    setSelectedCardId(nextCards[0]?.id);
  };

  const handleTimelinePinchZoom = (direction: number) => {
    setZoomIndex((index) =>
      Math.max(0, Math.min(ZOOM_LEVELS.length - 1, index + direction))
    );
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(scenarios, null, 2)], {
      type: "application/json"
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "finforward-scenarios.json";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const importJson = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as Scenario[];
        if (!Array.isArray(parsed) || parsed.length === 0) return;
        const normalized = normalizeScenarioReferences(parsed);
        setScenarios(normalized);
        setActiveScenarioId(normalized[0].id);
        setSelectedCardId(normalized[0].cards[0]?.id);
      } finally {
        event.target.value = "";
      }
    };
    reader.readAsText(file);
  };

  const final = result.final;
  const minWallet = Math.min(...result.months.map((month) => month.wallet));
  const firstGap = result.months.find((month) => month.wallet < 0 || month.cashGap > 0);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <ArrowDownToLine size={22} />
          <div>
            <strong>FinForward</strong>
            <span>timeline sandbox</span>
          </div>
        </div>
        <label>
          Сценарий
          <select
            value={activeScenario.id}
            onChange={(event) => {
              setActiveScenarioId(event.target.value);
              const next = scenarios.find((scenario) => scenario.id === event.target.value);
              setSelectedCardId(next?.cards[0]?.id);
              setDeleteScenarioArmed(false);
            }}
          >
            {scenarios.map((scenario) => (
              <option key={scenario.id} value={scenario.id}>
                {scenario.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grow">
          Название
          <input
            value={activeScenario.name}
            onChange={(event) => updateScenario({ name: event.target.value })}
          />
        </label>
        <label>
          Старт
          <input
            type="number"
            value={activeScenario.startBalance}
            onChange={(event) => updateScenario({ startBalance: Number(event.target.value) })}
          />
        </label>
        <label>
          Горизонт, мес
          <input
            type="number"
            min={12}
            max={360}
            value={activeScenario.horizonMonths}
            onChange={(event) => updateScenario({ horizonMonths: Number(event.target.value) })}
          />
        </label>
        <label className="zoom-control">
          Zoom
          <select
            value={zoomIndex}
            onChange={(event) => setZoomIndex(Number(event.target.value))}
          >
            {ZOOM_LEVELS.map((level, index) => (
              <option key={level.label} value={index}>
                {level.label}
              </option>
            ))}
          </select>
        </label>
        <div className="topbar-actions">
          <button type="button" className="icon-button" onClick={duplicateScenario} title="Клонировать сценарий">
            <Copy size={18} />
          </button>
          <button
            type="button"
            className={`icon-button delete-scenario-button ${deleteScenarioArmed ? "confirm" : ""}`}
            onClick={deleteActiveScenario}
            disabled={scenarios.length <= 1}
            title={
              scenarios.length <= 1
                ? "Нельзя удалить единственную стратегию"
                : deleteScenarioArmed
                  ? "Подтвердить удаление стратегии"
                  : "Удалить стратегию"
            }
          >
            {deleteScenarioArmed ? "Удалить?" : <Trash2 size={18} />}
          </button>
          <button type="button" className="icon-button" onClick={exportJson} title="Экспорт JSON">
            <Download size={18} />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={() => fileInputRef.current?.click()}
            title="Импорт JSON"
          >
            <Upload size={18} />
          </button>
        </div>
        <input ref={fileInputRef} hidden type="file" accept="application/json" onChange={importJson} />
      </header>

      <section className="summary-strip">
        <Metric label="Кошелек" value={formatMoney(final.wallet, activeScenario.currency)} tone={final.wallet < 0 ? "bad" : "good"} />
        <Metric label="Депозиты" value={formatMoney(final.deposits, activeScenario.currency)} />
        <Metric label="Активы" value={formatMoney(final.assets, activeScenario.currency)} />
        <Metric label="Долги" value={formatMoney(final.debts, activeScenario.currency)} tone={final.debts > 0 ? "warn" : "good"} />
        <Metric label="Net worth" value={formatMoney(final.netWorth, activeScenario.currency)} tone={final.netWorth < 0 ? "bad" : "good"} />
        <Metric
          label="Провал"
          value={firstGap ? monthLabel(firstGap.month) : "нет"}
          tone={firstGap ? "bad" : "good"}
        />
        <Metric label="Мин. кошелек" value={formatMoney(minWallet, activeScenario.currency)} tone={minWallet < 0 ? "bad" : "neutral"} />
      </section>

      <section className={`workspace ${isEditorOpen ? "" : "editor-collapsed"}`}>
        <aside className="palette">
          <h2>Карточки</h2>
          {(Object.keys(CARD_LABELS) as FinancialCard["type"][]).map((type) => (
            <button key={type} type="button" onClick={() => addCard(type)}>
              <Plus size={16} />
              {CARD_LABELS[type]}
            </button>
          ))}
          <div className="mini-panel">
            <LineChart size={18} />
            <strong>Помесячный расчет</strong>
            <span>Доходы, проценты, платежи, затем действия.</span>
          </div>
        </aside>

        <Timeline
          scenario={activeScenario}
          simulationMonths={result.months}
          mortgageStats={mortgageStats}
          monthWidth={ZOOM_LEVELS[zoomIndex].width}
          collapsedGroups={collapsedGroups}
          selectedCardId={selectedCardId}
          onToggleGroup={(groupId) =>
            setCollapsedGroups((items) => ({ ...items, [groupId]: !items[groupId] }))
          }
          onSelect={selectCard}
          onMove={(cardId, startMonth) => updateCard(cardId, { startMonth })}
          onPinchZoom={handleTimelinePinchZoom}
          onVisibleMonthChange={setVisibleStartMonth}
        />

        {isEditorOpen ? (
          <CardEditor
            scenario={activeScenario}
            card={selectedCard}
            mortgageStats={selectedCard ? mortgageStats.get(selectedCard.id) : undefined}
            onChange={(patch) => selectedCard && updateCard(selectedCard.id, patch)}
            onDelete={() => selectedCard && deleteCard(selectedCard.id)}
            onCollapse={() => setIsEditorOpen(false)}
          />
        ) : (
          <aside className="editor-rail">
            <button
              type="button"
              className="rail-toggle"
              onClick={() => setIsEditorOpen(true)}
              title="Показать настройки карточки"
            >
              <ChevronLeft size={16} />
            </button>
          </aside>
        )}
      </section>

      <section className="analytics">
        <CashflowChart scenario={activeScenario} months={result.months} />
        <div className="events-panel">
          <h2>Проблемные месяцы</h2>
          {result.months.filter((month) => month.wallet < 0 || month.events.some((event) => event.kind === "warning")).slice(0, 8).map((month) => (
            <div className="event-row" key={month.month}>
              <strong>{monthLabel(month.month)}</strong>
              <span>{formatMoney(month.wallet, activeScenario.currency)}</span>
            </div>
          ))}
          {!result.hasCashGap && <p className="empty">Кассовых разрывов нет.</p>}
        </div>
      </section>
    </main>
  );
}

function Metric({
  label,
  value,
  tone = "neutral"
}: {
  label: string;
  value: string;
  tone?: "neutral" | "good" | "warn" | "bad";
}) {
  return (
    <div className={`metric metric-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function Timeline({
  scenario,
  simulationMonths,
  mortgageStats,
  monthWidth,
  collapsedGroups,
  selectedCardId,
  onToggleGroup,
  onSelect,
  onMove,
  onPinchZoom,
  onVisibleMonthChange
}: {
  scenario: Scenario;
  simulationMonths: ReturnType<typeof runSimulation>["months"];
  mortgageStats: Map<string, MortgageStats>;
  monthWidth: number;
  collapsedGroups: Record<string, boolean>;
  selectedCardId?: string;
  onToggleGroup: (groupId: LaneGroupId) => void;
  onSelect: (id: string) => void;
  onMove: (cardId: string, startMonth: number) => void;
  onPinchZoom: (direction: number) => void;
  onVisibleMonthChange: (month: number) => void;
}) {
  const months = Array.from({ length: scenario.horizonMonths }, (_, index) => index);
  const timelineRef = useRef<HTMLElement | null>(null);
  const pinchDeltaRef = useRef(0);
  const dragStateRef = useRef<{
    cardId: string;
    startMonth: number;
    anchorMonth: number;
    clientX: number;
    pointerId: number;
    moved: boolean;
  } | null>(
    null
  );
  const suppressNextClickRef = useRef(false);
  const [dragPreview, setDragPreview] = useState<{
    cardId: string;
    monthDelta: number;
    offsetPx: number;
  } | null>(null);
  const layout = useMemo(
    () => buildTimelineLayout(scenario.cards, collapsedGroups),
    [scenario.cards, collapsedGroups]
  );
  const summaryStartRow = layout.rowCount + 2;
  const monthlySummaries = useMemo(
    () => simulationMonths.map((month) => buildMonthlySummary(month)),
    [simulationMonths]
  );
  const actualPrepaymentMonths = useMemo(() => {
    const items = new Map<string, number[]>();
    const prepaymentIds = new Set(
      scenario.cards
        .filter((card) => card.type === "mortgagePrepayment")
        .map((card) => card.id)
    );

    prepaymentIds.forEach((id) => items.set(id, []));
    simulationMonths.forEach((month) => {
      month.events.forEach((event) => {
        if (!prepaymentIds.has(event.cardId)) return;
        if (event.kind !== "debt" || !event.label.startsWith("Досрочное погашение")) {
          return;
        }
        const months = items.get(event.cardId) ?? [];
        if (!months.includes(month.month)) {
          items.set(event.cardId, [...months, month.month]);
        }
      });
    });
    return items;
  }, [scenario.cards, simulationMonths]);
  const actualDebtRanges = useMemo(() => {
    const ranges = new Map<string, { start: number; end: number }>();

    simulationMonths.forEach((month) => {
      month.activeDebts.forEach((debt) => {
        const current = ranges.get(debt.id);
        ranges.set(debt.id, {
          start: current ? Math.min(current.start, month.month) : month.month,
          end: current ? Math.max(current.end, month.month) : month.month
        });
      });
    });

    return ranges;
  }, [simulationMonths]);
  const actualEventAmounts = useMemo(() => {
    const items = new Map<string, Map<number, number>>();
    simulationMonths.forEach((month) => {
      month.events.forEach((event) => {
        if (event.kind !== "income" && event.kind !== "expense" && event.kind !== "debt") {
          return;
        }
        const cardAmounts = items.get(event.cardId) ?? new Map<number, number>();
        cardAmounts.set(month.month, (cardAmounts.get(month.month) ?? 0) + event.amount);
        items.set(event.cardId, cardAmounts);
      });
    });
    return items;
  }, [simulationMonths]);
  const indexedIncomeMarkers = useMemo(() => {
    const markers: Array<{ cardId: string; month: number; amount: number }> = [];

    scenario.cards
      .filter((card): card is IncomeCard => card.type === "income")
      .forEach((card) => {
        const amounts = actualEventAmounts.get(card.id);
        if (!amounts) return;
        let previousAmount = amounts.get(card.startMonth) ?? card.amount;
        for (let month = card.startMonth + 1; month < scenario.horizonMonths; month += 1) {
          const amount = amounts.get(month);
          if (amount === undefined) continue;
          if (Math.round(amount) === Math.round(previousAmount)) {
            previousAmount = amount;
            continue;
          }
          markers.push({ cardId: card.id, month, amount });
          previousAmount = amount;
        }
      });

    return markers;
  }, [actualEventAmounts, scenario.cards, scenario.horizonMonths]);
  const inflationExpenseMarkers = useMemo(() => {
    const markers: Array<{ cardId: string; month: number; amount: number }> = [];

    scenario.cards
      .filter(
        (card): card is ExpenseCard =>
          card.type === "expense" &&
          card.mode !== "once" &&
          card.annualInflationPercent !== 0
      )
      .forEach((card) => {
        const amounts = actualEventAmounts.get(card.id);
        if (!amounts) return;
        let previousAmount = amounts.get(card.startMonth) ?? card.amount;
        for (let month = card.startMonth + 1; month < scenario.horizonMonths; month += 1) {
          const amount = amounts.get(month);
          if (amount === undefined) continue;
          if (Math.round(amount) === Math.round(previousAmount)) {
            previousAmount = amount;
            continue;
          }
          markers.push({ cardId: card.id, month, amount });
          previousAmount = amount;
        }
      });

    return markers;
  }, [actualEventAmounts, scenario.cards, scenario.horizonMonths]);

  useEffect(() => {
    const element = timelineRef.current;
    if (!element) return undefined;

    const handleWheel = (event: globalThis.WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      pinchDeltaRef.current += event.deltaY;

      if (Math.abs(pinchDeltaRef.current) < 70) return;

      onPinchZoom(pinchDeltaRef.current < 0 ? 1 : -1);
      pinchDeltaRef.current = 0;
    };

    const preventBrowserGestureZoom = (event: Event) => {
      event.preventDefault();
    };

    const syncVisibleMonth = () => {
      const visibleMonth = Math.max(
        0,
        Math.min(
          scenario.horizonMonths - 1,
          Math.floor(element.scrollLeft / monthWidth)
        )
      );
      onVisibleMonthChange(visibleMonth);
    };

    syncVisibleMonth();
    element.addEventListener("wheel", handleWheel, { passive: false });
    element.addEventListener("scroll", syncVisibleMonth, { passive: true });
    element.addEventListener("gesturestart", preventBrowserGestureZoom, {
      passive: false
    });
    element.addEventListener("gesturechange", preventBrowserGestureZoom, {
      passive: false
    });

    return () => {
      element.removeEventListener("wheel", handleWheel);
      element.removeEventListener("scroll", syncVisibleMonth);
      element.removeEventListener("gesturestart", preventBrowserGestureZoom);
      element.removeEventListener("gesturechange", preventBrowserGestureZoom);
    };
  }, [monthWidth, onPinchZoom, onVisibleMonthChange, scenario.horizonMonths]);

  const releasePointerCapture = (
    target: EventTarget & HTMLButtonElement,
    pointerId: number
  ) => {
    if (target.hasPointerCapture(pointerId)) {
      target.releasePointerCapture(pointerId);
    }
  };

  return (
    <section className="timeline-wrap" ref={timelineRef}>
      <div
        className="timeline"
        style={{
          width: scenario.horizonMonths * monthWidth + 130,
          gridTemplateColumns: `130px repeat(${scenario.horizonMonths}, ${monthWidth}px)`,
          gridTemplateRows: `${HEADER_HEIGHT}px repeat(${layout.rowCount + SUMMARY_ROWS.length}, ${ROW_HEIGHT}px)`,
          minHeight: HEADER_HEIGHT + (layout.rowCount + SUMMARY_ROWS.length) * ROW_HEIGHT
        }}
      >
        <div className="timeline-corner">Timeline</div>
        {months.map((month) => {
          const dateParts = timelineDateParts(month);
          return (
            <div
              className={`month-head ${isTimelineYearStart(month) ? "year-start" : ""}`}
              key={`head-${month}`}
              style={{ gridColumn: month + 2, gridRow: 1 }}
            >
              <strong>{month % 12 === 0 ? `Год ${month / 12 + 1}` : monthLabel(month)}</strong>
              <span>
                <b>{dateParts.month}</b>
                <em>{dateParts.year}</em>
              </span>
            </div>
          );
        })}
        {layout.groups.map((group) => (
          <div
            className="lane-label"
            key={group.id}
            style={{
              gridColumn: 1,
              gridRow: `${group.startRow} / span ${group.rowSpan}`
            }}
          >
            <button
              type="button"
              className="lane-toggle"
              onClick={() => onToggleGroup(group.id)}
              title={group.collapsed ? "Развернуть группу" : "Свернуть группу"}
            >
              {group.collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
              <span>{group.label}</span>
              <em>{group.cardCount}</em>
            </button>
          </div>
        ))}
        {layout.groups.flatMap((group) =>
          Array.from({ length: group.rowSpan }, (_, index) => ({
            group,
            row: group.startRow + index
          }))
        ).map(({ group, row }) =>
          months.map((month) => (
            <div
              key={`${group.id}-${row}-${month}`}
              className={`month-cell ${isTimelineYearStart(month) ? "year-start" : ""}`}
              style={{ gridColumn: month + 2, gridRow: row }}
            />
          ))
        )}
        {SUMMARY_ROWS.map((row, index) => (
          <div
            className={`summary-label summary-${row.id}`}
            key={row.id}
            style={{ gridColumn: 1, gridRow: summaryStartRow + index }}
          >
            {row.label}
          </div>
        ))}
        {monthlySummaries.flatMap((summary) =>
          SUMMARY_ROWS.map((row, index) => {
            const value =
              row.id === "income"
                ? summary.income
                : row.id === "gain"
                  ? summary.capitalGain
                : row.id === "expense"
                  ? summary.expense
                  : summary.liquid;
            return (
              <div
                className={`summary-cell summary-${row.id} ${
                  isTimelineYearStart(summary.month) ? "year-start" : ""
                }`}
                key={`${row.id}-${summary.month}`}
                style={{ gridColumn: summary.month + 2, gridRow: summaryStartRow + index }}
                title={`${row.label}: ${formatNumber(value)}`}
              >
                {(row.id === "income" || row.id === "gain") && value > 0
                  ? "+"
                  : row.id === "expense" && value > 0
                    ? "-"
                    : ""}
                {formatNumber(value)}
              </div>
            );
          })
        )}
        {scenario.cards.flatMap((card) =>
          timelineOccurrences(
            card,
            scenario.horizonMonths,
            actualPrepaymentMonths.get(card.id),
            actualDebtRanges
          ).map((occurrence) => (
            <button
              key={`${card.id}-${occurrence.month}`}
              type="button"
              onPointerDown={(event) => {
                if (!occurrence.primary || event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                dragStateRef.current = {
                  cardId: card.id,
                  startMonth: card.startMonth,
                  anchorMonth: occurrence.month,
                  clientX: event.clientX,
                  pointerId: event.pointerId,
                  moved: false
                };
                setDragPreview({ cardId: card.id, monthDelta: 0, offsetPx: 0 });
              }}
              onPointerMove={(event) => {
                const dragState = dragStateRef.current;
                if (!dragState || dragState.cardId !== card.id) return;
                const offsetPx = event.clientX - dragState.clientX;
                const monthDelta = Math.round((event.clientX - dragState.clientX) / monthWidth);
                dragState.moved = dragState.moved || Math.abs(offsetPx) > 4;
                setDragPreview({ cardId: card.id, monthDelta, offsetPx });
              }}
              onPointerUp={(event) => {
                const dragState = dragStateRef.current;
                dragStateRef.current = null;
                setDragPreview(null);
                if (!dragState || dragState.cardId !== card.id) return;
                releasePointerCapture(event.currentTarget, dragState.pointerId);
                suppressNextClickRef.current = dragState.moved;
                const monthDelta = Math.round((event.clientX - dragState.clientX) / monthWidth);
                const maxStartMonth = Math.max(0, scenario.horizonMonths - 1);
                const nextStartMonth = Math.max(
                  0,
                  Math.min(maxStartMonth, dragState.anchorMonth + monthDelta)
                );
                if (nextStartMonth !== dragState.startMonth) {
                  onMove(card.id, nextStartMonth);
                }
              }}
              onPointerCancel={(event) => {
                const dragState = dragStateRef.current;
                dragStateRef.current = null;
                setDragPreview(null);
                if (dragState?.cardId === card.id) {
                  releasePointerCapture(event.currentTarget, dragState.pointerId);
                }
              }}
              onClick={() => {
                if (suppressNextClickRef.current) {
                  suppressNextClickRef.current = false;
                  return;
                }
                onSelect(card.id);
              }}
              className={[
                `timeline-card card-${card.type}`,
                occurrence.shape === "marker" ? "occurrence-card" : "",
                occurrence.shape === "inactive" ? "inactive-card" : "",
                selectedCardId === card.id ? "selected" : "",
                dragPreview?.cardId === card.id ? "dragging" : ""
              ]
                .filter(Boolean)
                .join(" ")}
              style={{
                gridColumn: `${occurrence.month + 2} / span ${occurrence.span}`,
                gridRow: layout.cardRows.get(card.id) ?? 2,
                transform:
                  dragPreview?.cardId === card.id
                    ? `translateX(${dragPreview.offsetPx}px)`
                    : undefined
              }}
              title={`${card.name} - ${monthLabel(occurrence.month)} (${timelineDateParts(occurrence.month).month} ${timelineDateParts(occurrence.month).year})${
                mortgageStats.get(card.id)
                  ? `\n\n${formatMortgageStatsTooltip(mortgageStats.get(card.id)!)}`
                  : ""
              }`}
            >
              <span>{occurrence.primary ? CARD_LABELS[card.type] : monthLabel(occurrence.month)}</span>
              <div className="card-main">
                <strong>{card.name}</strong>
                <small>
                  {occurrence.shape === "inactive"
                    ? "не сработало"
                    : timelineMoneyEffect(
                        card,
                        occurrence.month,
                        actualEventAmounts.get(card.id)?.get(occurrence.month) ??
                          (card.type === "income"
                            ? incomeAmountAtMonth(scenario, card, occurrence.month)
                            : undefined)
                      )}
                </small>
              </div>
              {isDebtSummaryCard(card) && mortgageStats.get(card.id) && (
                <em
                  className="card-info-badge"
                  title={formatMortgageStatsTooltip(mortgageStats.get(card.id)!)}
                  aria-hidden="true"
                >
                  i
                </em>
              )}
            </button>
          ))
        )}
        {indexedIncomeMarkers.map((marker) => (
          <div
            key={`${marker.cardId}-indexed-${marker.month}`}
            className="index-marker"
            style={{
              gridColumn: marker.month + 2,
              gridRow: layout.cardRows.get(marker.cardId) ?? 2
            }}
            title={`После индексации: ${formatNumber(marker.amount)}`}
          >
            {formatNumber(marker.amount)}
          </div>
        ))}
        {inflationExpenseMarkers.map((marker) => (
          <div
            key={`${marker.cardId}-inflation-${marker.month}`}
            className="index-marker expense-index-marker"
            style={{
              gridColumn: marker.month + 2,
              gridRow: layout.cardRows.get(marker.cardId) ?? 2
            }}
            title={`После инфляции: -${formatNumber(marker.amount)}`}
          >
            {formatNumber(marker.amount)}
          </div>
        ))}
      </div>
    </section>
  );
}

function timelineMoneyEffect(card: FinancialCard, month: number, actualAmount?: number) {
  const formatSigned = (amount: number) => {
    const sign = amount >= 0 ? "+" : "-";
    return `${sign}${formatNumber(Math.abs(Math.round(amount)))}`;
  };

  if (actualAmount !== undefined) {
    const sign =
      card.type === "expense" ||
      card.type === "mortgage" ||
      card.type === "mortgagePrepayment" ||
      card.type === "purchase"
        ? -1
        : 1;
    return formatSigned(actualAmount * sign);
  }

  if (card.type === "income") {
    if (card.mode === "percent_of_income" || card.mode === "annual_bonus") {
      return `+${card.percent}%`;
    }
    return formatSigned(card.amount);
  }

  if (card.type === "expense") {
    const yearsElapsed = Math.floor(Math.max(month - card.startMonth, 0) / 12);
    const amount = card.amount * Math.pow(1 + card.annualInflationPercent / 100, yearsElapsed);
    return formatSigned(-amount);
  }

  if (card.type === "deposit") {
    return formatSigned(-card.amount);
  }

  if (card.type === "mortgage") {
    if (card.mortgageKind === "new" && month === card.startMonth) {
      return formatSigned(-(card.downPayment ?? 0));
    }
    return formatSigned(-mortgageMonthlyPayment(card));
  }

  if (card.type === "purchase") {
    return formatSigned(-card.walletAmount);
  }

  if (card.type === "mortgagePrepayment") {
    return formatSigned(-card.amount);
  }

  if (card.type === "salaryIndexation") {
    return `+${card.annualPercent}%`;
  }

  return "";
}

function buildMonthlySummary(month: ReturnType<typeof runSimulation>["months"][number]) {
  const income = month.events.reduce((sum, event) => {
    if (event.kind === "income") return sum + event.amount;
    if (event.kind === "deposit" && event.label.startsWith("Проценты")) {
      return sum + event.amount;
    }
    return sum;
  }, 0);
  const expense = month.events.reduce((sum, event) => {
    if (event.kind === "expense") return sum + event.amount;
    if (
      event.kind === "debt" &&
      (event.label.startsWith("Платеж") || event.label.startsWith("Досрочное погашение"))
    ) {
      return sum + event.amount;
    }
    return sum;
  }, 0);

  return {
    month: month.month,
    income: Math.round(income),
    capitalGain: Math.round(month.capitalGain),
    expense: Math.round(expense),
    liquid: Math.round(month.wallet + month.deposits)
  };
}

function buildMortgageStats(
  scenario: Scenario,
  months: ReturnType<typeof runSimulation>["months"]
) {
  const stats = new Map<string, MortgageStats>();
  const finalMonth = months[months.length - 1];

  scenario.cards.forEach((card) => {
    if (!isDebtSummaryCard(card)) return;
    const principal = debtPrincipalForSummary(card);
    if (principal <= 0) return;

    const paymentMonths = new Set<number>();
    let regularPayments = 0;
    let prepayments = 0;

    months.forEach((month) => {
      month.events.forEach((event) => {
        if (event.kind !== "debt" || event.debtId !== card.id) return;
        if (event.label.startsWith("Платеж")) {
          regularPayments += event.amount;
          paymentMonths.add(month.month);
        }
        if (event.label.startsWith("Досрочное погашение")) {
          prepayments += event.amount;
          paymentMonths.add(month.month);
        }
      });
    });

    const lastPaymentMonth =
      paymentMonths.size > 0 ? Math.max(...Array.from(paymentMonths)) : undefined;
    const remainingDebt =
      finalMonth?.activeDebts.find((debt) => debt.id === card.id)?.remaining ?? 0;
    const totalPaid = regularPayments + prepayments;
    const paidMonths =
      lastPaymentMonth === undefined ? 0 : Math.max(1, lastPaymentMonth - card.startMonth + 1);
    const closed = paymentMonths.size > 0 && remainingDebt <= 0;
    const plannedMonths = card.termMonths;

    stats.set(card.id, {
      debtId: card.id,
      principal,
      downPayment: downPaymentForSummary(card),
      regularPayments: Math.round(regularPayments),
      prepayments: Math.round(prepayments),
      totalPaid: Math.round(totalPaid),
      interestOverpayment: Math.round(Math.max(0, totalPaid + remainingDebt - principal)),
      paidMonths,
      plannedMonths,
      savedMonths: closed ? Math.max(0, plannedMonths - paidMonths) : 0,
      remainingDebt: Math.round(remainingDebt),
      closed
    });
  });

  return stats;
}

function MortgageStatsPanel({ stats }: { stats: MortgageStats }) {
  return (
    <div className="mortgage-stats">
      <strong>Итог по ипотеке</strong>
      <StatsRow label="Статус" value={stats.closed ? "закрыта" : "еще активна"} />
      <StatsRow label="Гасилась" value={formatDuration(stats.paidMonths)} />
      <StatsRow label="Тело кредита" value={formatNumber(stats.principal)} />
      <StatsRow label="Обычные платежи" value={formatNumber(stats.regularPayments)} />
      <StatsRow label="Досрочно" value={formatNumber(stats.prepayments)} />
      <StatsRow label="Переплата %" value={formatNumber(stats.interestOverpayment)} />
      <StatsRow label="Заплачено по кредиту" value={formatNumber(stats.totalPaid)} />
      {stats.downPayment > 0 && (
        <StatsRow label="Всего с первым взносом" value={formatNumber(stats.totalPaid + stats.downPayment)} />
      )}
      {!stats.closed && <StatsRow label="Остаток долга" value={formatNumber(stats.remainingDebt)} />}
      {stats.closed && stats.savedMonths > 0 && (
        <StatsRow label="Срок сокращен на" value={formatDuration(stats.savedMonths)} />
      )}
    </div>
  );
}

function StatsRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="stats-row">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

function formatMortgageStatsTooltip(stats: MortgageStats) {
  const lines = [
    `Итог по ипотеке`,
    `Статус: ${stats.closed ? "закрыта" : "еще активна"}`,
    `Гасилась: ${formatDuration(stats.paidMonths)}`,
    `Тело кредита: ${formatNumber(stats.principal)}`,
    `Переплата %: ${formatNumber(stats.interestOverpayment)}`,
    `Заплачено по кредиту: ${formatNumber(stats.totalPaid)}`
  ];

  if (stats.prepayments > 0) {
    lines.push(`Досрочно: ${formatNumber(stats.prepayments)}`);
  }
  if (stats.downPayment > 0) {
    lines.push(`Всего с первым взносом: ${formatNumber(stats.totalPaid + stats.downPayment)}`);
  }
  if (!stats.closed) {
    lines.push(`Остаток долга: ${formatNumber(stats.remainingDebt)}`);
  }
  if (stats.closed && stats.savedMonths > 0) {
    lines.push(`Срок сокращен на: ${formatDuration(stats.savedMonths)}`);
  }

  return lines.join("\n");
}

function formatDuration(months: number) {
  if (months <= 0) return "0 мес.";
  const years = Math.floor(months / 12);
  const restMonths = months % 12;
  if (years === 0) return `${restMonths} мес.`;
  if (restMonths === 0) return `${years} г`;
  return `${years} г ${restMonths} мес.`;
}

function isDebtSummaryCard(card: FinancialCard): card is MortgageCard | PurchaseCard {
  return card.type === "mortgage" || (card.type === "purchase" && card.mortgageAmount > 0);
}

function debtPrincipalForSummary(card: MortgageCard | PurchaseCard) {
  return card.type === "mortgage" ? mortgageDebtPrincipal(card) : card.mortgageAmount;
}

function downPaymentForSummary(card: MortgageCard | PurchaseCard) {
  if (card.type === "purchase") return card.walletAmount;
  return card.mortgageKind === "new" ? Math.min(card.downPayment ?? 0, card.principal) : 0;
}

function mortgageMonthlyPayment(card: Extract<FinancialCard, { type: "mortgage" }>) {
  const paymentMode = mortgagePaymentMode(card);
  const principal = mortgageDebtPrincipal(card);
  return paymentMode === "fixed" && card.monthlyPayment && card.monthlyPayment > 0
    ? card.monthlyPayment
    : annuityPayment(principal, card.annualRatePercent, card.termMonths);
}

function mortgagePaymentMode(card: Extract<FinancialCard, { type: "mortgage" }>) {
  return card.paymentMode ?? (card.mortgageKind === "existing" ? "fixed" : "auto");
}

function mortgageDebtPrincipal(card: Extract<FinancialCard, { type: "mortgage" }>) {
  return card.mortgageKind === "new"
    ? Math.max(card.principal - (card.downPayment ?? 0), 0)
    : card.principal;
}

function downPaymentPercent(card: Extract<FinancialCard, { type: "mortgage" }>) {
  if (card.principal <= 0) return 0;
  return Math.round(((card.downPayment ?? 0) / card.principal) * 1000) / 10;
}

function preserveFixedMortgagePayment(
  card: Extract<FinancialCard, { type: "mortgage" }>,
  patch: Partial<Extract<FinancialCard, { type: "mortgage" }>>
) {
  if (mortgagePaymentMode(card) !== "fixed") return patch;
  return {
    monthlyPayment: mortgageMonthlyPayment(card),
    ...patch
  };
}

function timelineOccurrences(
  card: FinancialCard,
  horizonMonths: number,
  actualMonths?: number[],
  actualDebtRanges?: Map<string, { start: number; end: number }>
) {
  if (card.type === "mortgagePrepayment" && actualMonths) {
    if (actualMonths.length === 0) {
      return [
        {
          month: card.startMonth,
          primary: true,
          span: 2,
          shape: "inactive" as const
        }
      ];
    }

    const sortedMonths = [...actualMonths].sort((a, b) => a - b);
    const targetDebtEnd =
      card.targetDebtId && actualDebtRanges?.has(card.targetDebtId)
        ? actualDebtRanges.get(card.targetDebtId)!.end
        : undefined;
    const visualEnd =
      card.mode === "until_mortgage_end" && targetDebtEnd !== undefined
        ? targetDebtEnd
        : sortedMonths[sortedMonths.length - 1];
    const isMonthly =
      sortedMonths.length > 1 &&
      sortedMonths.every((month, index) => index === 0 || month - sortedMonths[index - 1] === 1);

    if (isMonthly || card.mode === "until_mortgage_end") {
      return [
        {
          month: sortedMonths[0],
          primary: true,
          span: visualEnd - sortedMonths[0] + 1,
          shape: "bar" as const
        }
      ];
    }

    return sortedMonths.map((month, index) => ({
      month,
      primary: index === 0,
      span: 1,
      shape: "marker" as const
    }));
  }

  if (card.type === "mortgage") {
    const range = actualDebtRanges?.get(card.id);
    if (range) {
      return [
        {
          month: card.startMonth,
          primary: true,
          span: Math.max(1, range.end - card.startMonth + 1),
          shape: "bar" as const
        }
      ];
    }
  }

  const continuous = continuousSpan(card, horizonMonths);
  if (continuous) {
    return [
      {
        month: card.startMonth,
        primary: true,
        span: continuous,
        shape: "bar" as const
      }
    ];
  }

  const recurring = recurringMonths(card, horizonMonths);
  if (recurring.length > 0) {
    return recurring.map((month, index) => ({
      month,
      primary: index === 0,
      span: 1,
      shape: "marker" as const
    }));
  }

  return [
    {
      month: card.startMonth,
      primary: true,
      span: cardSpan(card),
      shape: "bar" as const
    }
  ];
}

function continuousSpan(card: FinancialCard, horizonMonths: number) {
  const monthsLeft = Math.max(horizonMonths - card.startMonth, 1);

  if (card.type === "income" && card.mode === "duration_months") {
    return Math.max(1, Math.min(card.durationMonths, monthsLeft));
  }

  if (card.type === "expense") {
    if (card.mode === "duration_months") {
      return Math.max(1, Math.min(card.durationMonths, monthsLeft));
    }
    if (card.mode === "forever") {
      const endMonth = card.endMonth ?? horizonMonths - 1;
      return Math.max(1, Math.min(endMonth - card.startMonth + 1, monthsLeft));
    }
  }

  return 0;
}

function recurringMonths(card: FinancialCard, horizonMonths: number) {
  const months: number[] = [];
  const addCadence = (everyMonths: number, endMonth?: number) => {
    const step = Math.max(everyMonths, 1);
    const end = Math.min(endMonth ?? horizonMonths - 1, horizonMonths - 1);
    for (let month = card.startMonth; month <= end; month += step) {
      months.push(month);
    }
  };

  if (card.type === "income") {
    if (
      card.mode === "every_n_months" ||
      card.mode === "percent_of_income" ||
      card.mode === "annual_bonus"
    ) {
      addCadence(card.everyMonths, card.endMonth);
    }
  }

  if (card.type === "expense") {
    if (card.mode === "every_n_months") {
      addCadence(card.everyMonths, card.endMonth);
    }
  }

  if (card.type === "mortgagePrepayment") {
    if (card.mode === "duration_months") {
      const end = Math.min(card.startMonth + card.durationMonths, horizonMonths);
      for (let month = card.startMonth; month < end; month += 1) {
        months.push(month);
      }
    } else if (card.mode !== "once") {
      addCadence(card.everyMonths, card.endMonth);
    }
  }

  return months;
}

function buildTimelineLayout(
  cards: FinancialCard[],
  collapsedGroups: Record<string, boolean>
) {
  let nextRow = 2;
  const cardRows = new Map<string, number>();
  const groups = LANE_GROUPS.map((group) => {
    const groupCards = cards.filter((card) =>
      group.types.includes(card.type as never)
    );
    const collapsed = Boolean(collapsedGroups[group.id]);
    const rowSpan = collapsed ? 1 : Math.max(groupCards.length, 1);
    const startRow = nextRow;
    groupCards.forEach((card, index) => {
      cardRows.set(card.id, collapsed ? startRow : startRow + index);
    });
    nextRow += rowSpan;
    return {
      ...group,
      collapsed,
      startRow,
      rowSpan,
      cardCount: groupCards.length
    };
  });

  return {
    groups,
    cardRows,
    rowCount: nextRow - 2
  };
}

const cardSpan = (card: FinancialCard) => {
  if (card.type === "deposit") return Math.max(1, Math.min(card.termMonths, 12));
  if (card.type === "mortgage") return Math.max(1, Math.min(card.termMonths, 24));
  if (card.type === "income" && card.mode === "duration_months") return Math.max(1, Math.min(card.durationMonths, 24));
  if (card.type === "expense" && card.mode === "duration_months") return Math.max(1, Math.min(card.durationMonths, 24));
  return 2;
};

function CardEditor({
  scenario,
  card,
  mortgageStats,
  onChange,
  onDelete,
  onCollapse
}: {
  scenario: Scenario;
  card?: FinancialCard;
  mortgageStats?: MortgageStats;
  onChange: (patch: Partial<FinancialCard>) => void;
  onDelete: () => void;
  onCollapse: () => void;
}) {
  if (!card) {
    return (
      <aside className="editor">
        <div className="editor-head">
          <h2>Инспектор</h2>
          <button
            type="button"
            className="panel-toggle"
            onClick={onCollapse}
            title="Скрыть настройки"
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <p className="empty">Выбери карточку на timeline.</p>
      </aside>
    );
  }

  const incomes = scenario.cards.filter((item): item is IncomeCard => item.type === "income");
  const debts = scenario.cards.filter(
    (item) => item.type === "mortgage" || item.type === "purchase"
  );

  return (
    <aside className="editor">
      <div className="editor-head">
        <h2>{CARD_LABELS[card.type]}</h2>
        <div className="editor-actions">
          <button type="button" className="danger" onClick={onDelete}>
            Удалить
          </button>
          <button
            type="button"
            className="panel-toggle"
            onClick={onCollapse}
            title="Скрыть настройки"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <Field label="Название">
        <input value={card.name} onChange={(event) => onChange({ name: event.target.value })} />
      </Field>
      <Field label="Месяц старта">
        <input
          type="number"
          min={0}
          max={scenario.horizonMonths - 1}
          value={card.startMonth}
          onChange={(event) => onChange({ startMonth: Number(event.target.value) })}
        />
      </Field>

      {card.type === "income" && (
        <>
          <Field label="Режим">
            <select
              value={card.mode}
              onChange={(event) => onChange({ mode: event.target.value as IncomeCard["mode"] })}
            >
              <option value="once">Разово</option>
              <option value="every_n_months">Раз в N месяцев</option>
              <option value="duration_months">В течение K месяцев</option>
              <option value="percent_of_income">% от дохода</option>
              <option value="annual_bonus">Годовая премия</option>
            </select>
          </Field>
          {card.mode !== "percent_of_income" && card.mode !== "annual_bonus" && (
            <MoneyField label="Сумма" value={card.amount} onChange={(amount) => onChange({ amount })} />
          )}
          {(card.mode === "every_n_months" || card.mode === "percent_of_income" || card.mode === "annual_bonus") && (
            <NumberField label="Каждые N мес." value={card.everyMonths} onChange={(everyMonths) => onChange({ everyMonths })} />
          )}
          {card.mode === "duration_months" && (
            <NumberField label="Длительность, мес." value={card.durationMonths} onChange={(durationMonths) => onChange({ durationMonths })} />
          )}
          {(card.mode === "percent_of_income" || card.mode === "annual_bonus") && (
            <>
              <Field label="Источник">
                <select value={card.sourceIncomeId ?? ""} onChange={(event) => onChange({ sourceIncomeId: event.target.value })}>
                  <option value="">Выбрать доход</option>
                  {incomes.filter((income) => income.id !== card.id).map((income) => (
                    <option key={income.id} value={income.id}>{income.name}</option>
                  ))}
                </select>
              </Field>
              <PercentField label="% от источника" value={card.percent} onChange={(percent) => onChange({ percent })} />
              <NumberField label="Предыдущих мес." value={card.sourceMonths} onChange={(sourceMonths) => onChange({ sourceMonths })} />
            </>
          )}
        </>
      )}

      {card.type === "expense" && (
        <ExpenseEditor card={card} onChange={onChange} />
      )}

      {card.type === "deposit" && (
        <>
          <MoneyField label="Сумма" value={card.amount} onChange={(amount) => onChange({ amount })} />
          <PercentField label="Ставка, %" value={card.annualRatePercent} onChange={(annualRatePercent) => onChange({ annualRatePercent })} />
          <NumberField label="Срок, мес." value={card.termMonths} onChange={(termMonths) => onChange({ termMonths })} />
          <Field label="Проценты">
            <select value={card.interestTarget} onChange={(event) => onChange({ interestTarget: event.target.value as "capitalized" | "wallet" })}>
              <option value="capitalized">Капитализировать</option>
              <option value="wallet">В кошелек</option>
            </select>
          </Field>
        </>
      )}

      {card.type === "mortgage" && (
        <>
          <Field label="Тип ипотеки">
            <select
              value={card.mortgageKind ?? "existing"}
              onChange={(event) =>
                onChange({ mortgageKind: event.target.value as "new" | "existing" })
              }
            >
              <option value="existing">Уже есть</option>
              <option value="new">Новая</option>
            </select>
          </Field>
          <Field label="Платеж">
            <select
              value={mortgagePaymentMode(card)}
              onChange={(event) => {
                const paymentMode = event.target.value as "fixed" | "auto";
                onChange({
                  paymentMode,
                  monthlyPayment:
                    paymentMode === "fixed" ? mortgageMonthlyPayment(card) : card.monthlyPayment
                });
              }}
            >
              <option value="fixed">Фиксированный</option>
              <option value="auto">Авто по сроку</option>
            </select>
          </Field>
          <MoneyField
            label={card.mortgageKind === "new" ? "Цена объекта" : "Остаток долга"}
            value={card.principal}
            onChange={(principal) =>
              onChange(preserveFixedMortgagePayment(card, { principal }))
            }
          />
          {card.mortgageKind === "new" && (
            <>
              <MoneyField
                label="Первоначальный взнос"
                value={card.downPayment ?? 0}
                onChange={(downPayment) =>
                  onChange(preserveFixedMortgagePayment(card, { downPayment }))
                }
              />
              <PercentField
                label="% от объекта"
                value={downPaymentPercent(card)}
                onChange={(percent) =>
                  onChange(
                    preserveFixedMortgagePayment(card, {
                      downPayment: Math.round(card.principal * (percent / 100))
                    })
                  )
                }
              />
              <Field label="Сумма кредита">
                <input value={formatNumber(mortgageDebtPrincipal(card))} readOnly />
              </Field>
            </>
          )}
          <PercentField
            label="Ставка, %"
            value={card.annualRatePercent}
            onChange={(annualRatePercent) =>
              onChange(preserveFixedMortgagePayment(card, { annualRatePercent }))
            }
          />
          <NumberField
            label={card.mortgageKind === "new" ? "Срок, мес." : "Осталось мес."}
            value={card.termMonths}
            onChange={(termMonths) =>
              onChange(preserveFixedMortgagePayment(card, { termMonths }))
            }
          />
          <MoneyField
            label="Ежемесячный платеж"
            value={mortgageMonthlyPayment(card)}
            onChange={(monthlyPayment) => onChange({ monthlyPayment, paymentMode: "fixed" })}
          />
          {mortgageStats && <MortgageStatsPanel stats={mortgageStats} />}
        </>
      )}

      {card.type === "purchase" && (
        <>
          <Field label="Актив">
            <input value={card.assetName} onChange={(event) => onChange({ assetName: event.target.value })} />
          </Field>
          <MoneyField label="Цена" value={card.price} onChange={(price) => onChange({ price })} />
          <MoneyField label="Из кошелька" value={card.walletAmount} onChange={(walletAmount) => onChange({ walletAmount })} />
          <MoneyField label="В ипотеку" value={card.mortgageAmount} onChange={(mortgageAmount) => onChange({ mortgageAmount })} />
          <PercentField label="Ставка, %" value={card.annualRatePercent} onChange={(annualRatePercent) => onChange({ annualRatePercent })} />
          <NumberField label="Срок, мес." value={card.termMonths} onChange={(termMonths) => onChange({ termMonths })} />
          <PercentField label="Рост актива, %" value={card.annualAssetGrowthPercent} onChange={(annualAssetGrowthPercent) => onChange({ annualAssetGrowthPercent })} />
          {mortgageStats && <MortgageStatsPanel stats={mortgageStats} />}
        </>
      )}

      {card.type === "mortgagePrepayment" && (
        <PrepaymentEditor card={card} debts={debts} onChange={onChange} />
      )}

      {card.type === "salaryIndexation" && (
        <>
          <Field label="Доход">
            <select value={card.targetIncomeId ?? ""} onChange={(event) => onChange({ targetIncomeId: event.target.value })}>
              <option value="">Выбрать доход</option>
              {incomes.map((income) => (
                <option key={income.id} value={income.id}>{income.name}</option>
              ))}
            </select>
          </Field>
          <PercentField label="Индексация, %" value={card.annualPercent} onChange={(annualPercent) => onChange({ annualPercent })} />
          <NumberField label="Каждые N мес." value={card.everyMonths} onChange={(everyMonths) => onChange({ everyMonths })} />
        </>
      )}
      <small className="card-id">id: {card.id}</small>
    </aside>
  );
}

function ExpenseEditor({
  card,
  onChange
}: {
  card: ExpenseCard;
  onChange: (patch: Partial<FinancialCard>) => void;
}) {
  return (
    <>
      <Field label="Режим">
        <select value={card.mode} onChange={(event) => onChange({ mode: event.target.value as ExpenseCard["mode"] })}>
          <option value="once">Разово</option>
          <option value="every_n_months">Раз в N месяцев</option>
          <option value="duration_months">В течение K месяцев</option>
          <option value="forever">Всегда</option>
        </select>
      </Field>
      <MoneyField label="Сумма" value={card.amount} onChange={(amount) => onChange({ amount })} />
      {(card.mode === "every_n_months" || card.mode === "forever") && (
        <NumberField label="Каждые N мес." value={card.everyMonths} onChange={(everyMonths) => onChange({ everyMonths })} />
      )}
      {card.mode === "duration_months" && (
        <NumberField label="Длительность, мес." value={card.durationMonths} onChange={(durationMonths) => onChange({ durationMonths })} />
      )}
      <PercentField label="Инфляция, %" value={card.annualInflationPercent} onChange={(annualInflationPercent) => onChange({ annualInflationPercent })} />
    </>
  );
}

function PrepaymentEditor({
  card,
  debts,
  onChange
}: {
  card: MortgagePrepaymentCard;
  debts: FinancialCard[];
  onChange: (patch: Partial<FinancialCard>) => void;
}) {
  return (
    <>
      <Field label="Ипотека">
        <select value={card.targetDebtId ?? ""} onChange={(event) => onChange({ targetDebtId: event.target.value })}>
          <option value="">Первая активная</option>
          {debts.map((debt) => (
            <option key={debt.id} value={debt.id}>{debt.name}</option>
          ))}
        </select>
      </Field>
      <Field label="Режим">
        <select value={card.mode} onChange={(event) => onChange({ mode: event.target.value as MortgagePrepaymentCard["mode"] })}>
          <option value="once">Разово</option>
          <option value="every_n_months">Раз в N месяцев</option>
          <option value="duration_months">В течение K месяцев</option>
          <option value="until_mortgage_end">До конца ипотеки</option>
        </select>
      </Field>
      <MoneyField label="Сумма" value={card.amount} onChange={(amount) => onChange({ amount })} />
      {(card.mode === "every_n_months" || card.mode === "until_mortgage_end") && (
        <NumberField label="Каждые N мес." value={card.everyMonths} onChange={(everyMonths) => onChange({ everyMonths })} />
      )}
      {card.mode === "duration_months" && (
        <NumberField label="Длительность, мес." value={card.durationMonths} onChange={(durationMonths) => onChange({ durationMonths })} />
      )}
      <Field label="Стратегия">
        <select value={card.strategy} onChange={(event) => onChange({ strategy: event.target.value as MortgagePrepaymentCard["strategy"] })}>
          <option value="reduce_term">Уменьшить срок</option>
          <option value="reduce_payment">Уменьшить платеж</option>
        </select>
      </Field>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function MoneyField({
  label,
  value,
  onChange
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field label={label}>
      <input
        inputMode="numeric"
        value={formatNumber(value)}
        onChange={(event) => onChange(parseFormattedNumber(event.target.value))}
      />
    </Field>
  );
}

function parseFormattedNumber(value: string) {
  const normalized = value.replace(/[^\d,-]/g, "").replace(",", ".");
  return Number(normalized) || 0;
}

function NumberField({
  label,
  value,
  step = 1,
  onChange
}: {
  label: string;
  value: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field label={label}>
      <input type="number" step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </Field>
  );
}

function PercentField({
  label,
  value,
  onChange
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return <NumberField label={label} value={value} step={0.1} onChange={onChange} />;
}

function CashflowChart({
  scenario,
  months
}: {
  scenario: Scenario;
  months: ReturnType<typeof runSimulation>["months"];
}) {
  const width = 920;
  const height = 260;
  const values = months.flatMap((month) => [month.wallet, month.deposits, month.netWorth]);
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const x = (index: number) => (index / Math.max(months.length - 1, 1)) * width;
  const y = (value: number) => height - ((value - min) / (max - min)) * height;
  const line = (selector: (month: (typeof months)[number]) => number) =>
    months.map((month, index) => `${x(index)},${y(selector(month))}`).join(" ");

  return (
    <div className="chart-panel">
      <div className="chart-head">
        <h2>Прогноз</h2>
        <div className="legend">
          <span className="wallet-dot" /> Кошелек
          <span className="deposit-dot" /> Депозиты
          <span className="worth-dot" /> Net worth
        </div>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="График прогноза">
        <line x1="0" y1={y(0)} x2={width} y2={y(0)} className="zero-line" />
        <polyline points={line((month) => month.wallet)} className="chart-line wallet-line" />
        <polyline points={line((month) => month.deposits)} className="chart-line deposit-line" />
        <polyline points={line((month) => month.netWorth)} className="chart-line worth-line" />
      </svg>
      <div className="chart-scale">
        <span>{formatMoney(max, scenario.currency)}</span>
        <span>{formatMoney(min, scenario.currency)}</span>
      </div>
    </div>
  );
}
