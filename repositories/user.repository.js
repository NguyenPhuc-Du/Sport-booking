const User = require("../models/user.model");
const Otp = require("../models/otp.model");
const { BaseRepository } = require("./base.repository");

class UserRepository extends BaseRepository {
  constructor() {
    super(User);
  }

  findByEmail(email, select = "") {
    const query = this.findOne({ email: String(email || "").trim().toLowerCase() });
    return select ? query.select(select) : query;
  }

  async findUsersMap(rawIds = [], selectFields = "fullName phone email") {
    const users = await this.findByIds(rawIds, selectFields);
    return new Map(users.map((u) => [String(u._id), u]));
  }

  updateLastLogin(userId, at = new Date()) {
    return this.updateOne({ _id: userId }, { last_login_at: at });
  }
}

class OtpRepository extends BaseRepository {
  constructor() {
    super(Otp);
  }
}

module.exports = {
  userRepository: new UserRepository(),
  otpRepository: new OtpRepository(),
  UserRepository,
  OtpRepository,
};
