import { MEAL_TIME_LABELS, round, type MealBudget } from '@/lib/recommendation';

export default function BudgetSummary({ budget }: { budget: MealBudget }) {
  return <section aria-label="本餐营养预算" className="budget-summary text-sm text-gray-800 space-y-3 border-t border-gray-200 pt-4">
    <p className="font-semibold">{MEAL_TIME_LABELS[budget.time]}能用一天额度的 {budget.share * 100}%</p>
    <table className="w-full text-right text-xs">
      <caption className="sr-only">本餐额度及已记录摄入量</caption>
      <thead><tr><th className="text-left py-1">营养</th><th>本餐额度</th><th>已经记了</th><th>现在可用</th></tr></thead>
      <tbody>{([['碳水', budget.carbs, 'g'], ['钠', budget.sodium, 'mg']] as const).map(([label, value, unit]) =>
        <tr key={label}><th className="text-left py-1 font-normal">{label} ({unit})</th><td>{round(value.target)}</td><td>{round(value.consumed)}</td><td className="font-semibold">{round(value.available)}</td></tr>)}</tbody>
    </table>
    <p className="text-xs text-gray-600">一天的额度按早餐 30%、午餐 40%、晚餐 30% 分开。如果今天剩得更少，就按今天还剩多少来算。</p>
    {budget.unassignedCount > 0 && <p className="text-xs text-amber-800">还有 {budget.unassignedCount} 条饮食没选餐次，先在这餐给它们留出碳水 {round(budget.carbs.unassigned)} 克、钠 {round(budget.sodium.unassigned)} 毫克。去饮食日记补选餐次后，额度会重新算。</p>}
  </section>;
}
