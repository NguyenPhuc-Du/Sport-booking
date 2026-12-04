function toUserDto(user) {
  if (!user) return null;
  return {
    id: String(user._id),
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    avatarUrl: user.avatar_url || null,
    status: user.status,
  };
}

function toAuthSessionDto(token, user) {
  return {
    token,
    user: toUserDto(user),
  };
}

function toProfileResponseDto(user, notifications = []) {
  return {
    user: toUserDto(user),
    notifications,
  };
}

module.exports = {
  toUser: toUserDto,
  toUserDto,
  toAuthSessionDto,
  toProfileResponseDto,
};
