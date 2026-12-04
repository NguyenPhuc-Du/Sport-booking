const Role = require("../models/role.model");
const Permission = require("../models/permission.model");
const RolePermission = require("../models/role-permission.model");
const UserRole = require("../models/user-role.model");
const MenuItem = require("../models/menu-item.model");
const { BaseRepository } = require("./base.repository");

class RoleRepository extends BaseRepository {
  constructor() {
    super(Role);
  }
}

class PermissionRepository extends BaseRepository {
  constructor() {
    super(Permission);
  }
}

class RolePermissionRepository extends BaseRepository {
  constructor() {
    super(RolePermission);
  }
}

class UserRoleRepository extends BaseRepository {
  constructor() {
    super(UserRole);
  }
}

class MenuItemRepository extends BaseRepository {
  constructor() {
    super(MenuItem);
  }
}

module.exports = {
  roleRepository: new RoleRepository(),
  permissionRepository: new PermissionRepository(),
  rolePermissionRepository: new RolePermissionRepository(),
  userRoleRepository: new UserRoleRepository(),
  menuItemRepository: new MenuItemRepository(),
  RoleRepository,
  PermissionRepository,
  RolePermissionRepository,
  UserRoleRepository,
  MenuItemRepository,
};
