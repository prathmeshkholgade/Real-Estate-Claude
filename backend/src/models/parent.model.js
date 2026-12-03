import { DataTypes } from 'sequelize';

// Table: parents (migration 20261203160200): one row per person and school, shared by siblings.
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
    },
    { tableName: 'parents', underscored: true },
  );

  Parent.associate = (models) => {
    Parent.belongsTo(models.School, { foreignKey: 'schoolId', as: 'school' });
    Parent.hasMany(models.StudentGuardian, { foreignKey: 'parentId', as: 'guardianLinks' });
  };

  return Parent;
};
