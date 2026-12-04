const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { userRepository: User } = require("../../repositories/user.repository");

module.exports.login = async (email, preloadedUser = null) => {
  const user =
    preloadedUser ||
    (await User.findOne({
      email: email,
      status: "active",
      deleted_at: null,
    })
      .select("-password_hash")
      .lean());

  await User.updateOne({ _id: user._id }, { $set: { last_login_at: new Date() } });

  const recordUser = {
    id: user._id,
    email: user.email || email,
    phone: user.phone,
  };

  const accessToken = jwt.sign(recordUser, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

  return { user, accessToken };
};

module.exports.register = async (body) => {
  const { fullName, phone, email, password } = body;

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(password, salt);

  return await User.create({
    fullName,
    phone,
    email,
    password_hash: hashedPassword,
    role: "USER",
  });
};
