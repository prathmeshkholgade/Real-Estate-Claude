import { DataTypes } from 'sequelize';
import { RELATIONSHIPS } from '@real-estate/shared';

// Table: guardian_unlinkings (migration 20261204160000): who unlinked a guardian, and when (PAR-BR-42).
// Written in the transaction that deletes the link, and never changed (a trigger refuses it).
export const defineGuardianUnlinking = (sequelize) => {
  const GuardianUnlinking = sequelize.define(
    'GuardianUnlinking',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      studentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      parentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      relationship: { type: DataTypes.ENUM(...RELATIONSHIPS), allowNull: false },
      // Whether the guardian was marked "No app access" for this child.
      hadNoAppAccess: { type: DataTypes.BOOLEAN, allowNull: false },
      unlinkedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize.literal('CURRENT_TIMESTAMP'),
      },
      unlinkedByUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    },
    { tableName: 'guardian_unlinkings', underscored: true, timestamps: false },
  );

  GuardianUnlinking.associate = (models) => {
    GuardianUnlinking.belongsTo(models.Student, { foreignKey: 'studentId', as: 'student' });
    GuardianUnlinking.belongsTo(models.Parent, { foreignKey: 'parentId', as: 'parent' });
    GuardianUnlinking.belongsTo(models.User, { foreignKey: 'unlinkedByUserId', as: 'unlinkedBy' });
  };

  return GuardianUnlinking;
};
