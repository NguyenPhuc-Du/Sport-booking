const lines = (req, res) => res.redirect("/admin/commissions");
const reconcile = (req, res) => res.redirect("/admin/commissions?tab=doi-soat");
const report = (req, res) => res.redirect("/admin/analytics");

module.exports = { lines, reconcile, report };
