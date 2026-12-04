const { formatVnd } = require("../../helpers/format");

function toCashflowRowDto(label, revenue, expense) {
  const rev = Number(revenue || 0);
  const exp = Number(expense || 0);
  const profit = rev - exp;
  return {
    label,
    revenue: rev,
    expense: exp,
    profit,
    revenueText: formatVnd(rev),
    expenseText: formatVnd(exp),
    profitText: formatVnd(profit),
  };
}

module.exports = {
  toCashflowRowDto,
};
