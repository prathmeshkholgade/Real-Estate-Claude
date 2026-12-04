import { DataTypes } from 'sequelize';

// Table: parents (migrations 20261203160200 and 20261204160000): one row per person and school, shared by
// siblings. `version` and "last changed" are about the parent's own details, not the links to children.
export const defineParent = (sequelize) => {
  const Parent = sequelize.define(
    'Parent',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      fullName: { type: DataTypes.STRING(100), allowNull: false },
      mobile: { type: DataTypes.STRING(16), allowNull: true },
      email: { type: DataTypes.STRING(254), allowNull: true },
      occupation: { type: DataTypes.STRING(100), allowNull: true },
      address: { type: DataTypes.STRING(300), allowNull: true },
      // Only for contact, never for signing in (PAR-BR-12).
      alternateNumber: { type: DataTypes.STRING(16), allowNull: true },
      version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
      lastChangedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize.literal('CURRENT_TIMESTAMP'),
      },
      lastChangedByUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    },
    { tableName: 'parents', underscored: true },
  );

  Parent.associate = (models) => {
    Parent.belongsTo(models.School, { foreignKey: 'schoolId', as: 'school' });
    Parent.hasMany(models.StudentGuardian, { foreignKey: 'parentId', as: 'guardianLinks' });
    Parent.belongsTo(models.User, { foreignKey: 'lastChangedByUserId', as: 'lastChangedBy' });
  };

  return Parent;
};
