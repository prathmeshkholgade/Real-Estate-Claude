import { DataTypes } from 'sequelize';
import { RELATIONSHIPS } from '@real-estate/shared';

// student_guardians.app_access_slot: 1 = primary contact (always has app access), 2 = the other
// guardian with app access, NULL = none (STU-BR-24 to 27). The API never shows the slot.
export const PRIMARY_CONTACT_SLOT = 1;
export const SECOND_APP_ACCESS_SLOT = 2;

// Table: student_guardians (migrations 20261203160200 and 20261204160000).
export const defineStudentGuardian = (sequelize) => {
  const StudentGuardian = sequelize.define(
    'StudentGuardian',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      studentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      parentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      relationship: { type: DataTypes.ENUM(...RELATIONSHIPS), allowNull: false },
      appAccessSlot: { type: DataTypes.TINYINT.UNSIGNED, allowNull: true },
      isPrimaryContact: {
        type: new DataTypes.VIRTUAL(DataTypes.BOOLEAN, ['appAccessSlot']),
        get() {
          return this.getDataValue('appAccessSlot') === PRIMARY_CONTACT_SLOT;
        },
      },
      hasAppAccess: {
        type: new DataTypes.VIRTUAL(DataTypes.BOOLEAN, ['appAccessSlot']),
        get() {
          return this.getDataValue('appAccessSlot') != null;
        },
      },
      // The mark "No app access" (PAR-BR-33 to 41). Excluded from every query unless the "withMark" scope
      // is used, because only people with parents.edit may see it (PAR-BR-40).
      noAppAccess: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      mayPickUp: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      lastChangedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize.literal('CURRENT_TIMESTAMP'),
      },
      lastChangedByUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    },
    {
      tableName: 'student_guardians',
      underscored: true,
      defaultScope: { attributes: { exclude: ['noAppAccess'] } },
      scopes: { withMark: {} }, // every column, like User's "withPassword"
    },
  );

  StudentGuardian.associate = (models) => {
    StudentGuardian.belongsTo(models.Student, { foreignKey: 'studentId', as: 'student' });
    StudentGuardian.belongsTo(models.Parent, { foreignKey: 'parentId', as: 'parent' });
    StudentGuardian.belongsTo(models.User, {
      foreignKey: 'lastChangedByUserId',
      as: 'lastChangedBy',
    });
  };

  return StudentGuardian;
};
