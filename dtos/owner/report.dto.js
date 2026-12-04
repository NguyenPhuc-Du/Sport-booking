const { formatMoney } = require("../../helpers/format");

function toReportMoneyRowDto(label, thu, chi) {
  const revenue = Number(thu || 0);
  const expense = Number(chi || 0);
  const profit = revenue - expense;
  return {
    label,
    thu: revenue,
    chi: expense,
    loi: profit,
    thuText: formatMoney(revenue),
    chiText: formatMoney(expense),
    loiText: formatMoney(profit),
  };
}

module.exports = {
  toReportMoneyRowDto,
};
