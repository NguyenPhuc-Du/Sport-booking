require("dotenv").config();
const mongoose = require("mongoose");

const DROP_LIST = [
  "refreshments", // empty legacy; owner route chỉ redirect
  "subscription_plans", // chỉ còn trong docs, không có model/service đang chạy
  "owner_subscriptions", // chỉ còn trong docs
  "platform_transactions", // thay bằng ledger_entries
  "admin_audit_logs", // chỉ trong docs HUONG_DAN, không có model
];

(async () => {
  await mongoose.connect(process.env.MONGODB_URL || process.env.DATABASE_URL);
  const db = mongoose.connection.db;

  for (const name of DROP_LIST) {
    const exists = (await db.listCollections({ name }).toArray()).length > 0;
    if (!exists) {
      console.log("SKIP missing", name);
      continue;
    }
    const n = await db.collection(name).countDocuments();
    await db.dropCollection(name);
    console.log("DROPPED", name, "docs=", n);
  }

  const u = await db.collection("venues").updateMany(
    { is_featured: { $exists: true } },
    { $unset: { is_featured: "" } },
  );
  console.log(
    "UNSET venues.is_featured matched=",
    u.matchedCount,
    "modified=",
    u.modifiedCount,
  );

  const names = (await db.listCollections().toArray()).map((c) => c.name).sort();
  console.log("REMAINING", names.length);
  console.log(names.join(","));
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
