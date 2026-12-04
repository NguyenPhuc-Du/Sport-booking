const jwt = require("jsonwebtoken");
const { userRepository: User } = require("../repositories/user.repository");
const cache = require("../helpers/memory-cache");

const AUTH_TTL = 30 * 1000;

module.exports.requireAuth = async (req, res, next) => {
  const accessToken = req.cookies.access_token;

  if (!accessToken || typeof accessToken !== "string") {
    return res.redirect("/auth/login");
  }

  try {
    const decoded = jwt.verify(accessToken, process.env.JWT_SECRET);
    const user = await cache.remember(`owner:auth:${decoded.id}`, AUTH_TTL, () =>
      User.findById(decoded.id).select("-password_hash").lean(),
    );

    if (!user || user.status !== "active" || user.deleted_at) {
      res.clearCookie("access_token");
      return res.redirect("/auth/login");
    }

    res.locals.user = user;
    res.locals.user.id = user._id.toString();
    return next();
  } catch (error) {
    // Token cũ / JWT_SECRET đổi / chữ ký không khớp → xóa cookie và bắt login lại
    res.clearCookie("access_token");
    return res.redirect("/auth/login");
  }
};