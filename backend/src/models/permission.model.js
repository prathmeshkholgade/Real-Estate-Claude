import { DataTypes } from 'sequelize';

// Table: permissions (migration 20261130120004). The generated column `module` is not declared,
// so the model never writes it; read it with attributes: [..., [sequelize.col('module'), 'module']].
export const definePermission = (sequelize) => {
  const Permission = sequelize.define(
    'Permission',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      code: { type: DataTypes.STRING(60), allowNull: false, unique: 'uq_permissions_code' },
      description: { type: DataTypes.STRING(150), allowNull: false },
    },
    { tableName: 'permissions', underscored: true },
  );

  Permission.associate = (models) => {
    Permission.belongsToMany(models.Role, {
      through: models.RolePermission,
      foreignKey: 'permissionId',
      otherKey: 'roleId',
      as: 'roles',
    });
  };

  return Permission;
};
