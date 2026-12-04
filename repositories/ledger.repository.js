const Ledger = require("../models/ledger-entry.model");
const PaymentTransaction = require("../models/payment-transaction.model");
const Payout = require("../models/payout.model");
const { BaseRepository } = require("./base.repository");

class LedgerRepository extends BaseRepository {
  constructor() {
    super(Ledger);
  }
}

class PaymentTransactionRepository extends BaseRepository {
  constructor() {
    super(PaymentTransaction);
  }
}

class PayoutRepository extends BaseRepository {
  constructor() {
    super(Payout);
  }
}

module.exports = {
  ledgerRepository: new LedgerRepository(),
  paymentTransactionRepository: new PaymentTransactionRepository(),
  payoutRepository: new PayoutRepository(),
  LedgerRepository,
  PaymentTransactionRepository,
  PayoutRepository,
};
