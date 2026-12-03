import { DataTypes } from 'sequelize';
import { RELATIONSHIPS } from '@real-estate/shared';

// Table: student_draft_guardians (migration 20261203160400): typed in, or an existing parent
// (parentId). An existing parent's details are read from parents; only a missing address may be
// filled in here (STU-BR-84). Position 1 becomes the primary contact.
export const defineStudentDraftGuardian = (sequelize) => {
  const StudentDraftGuardian = sequelize.define(
    'StudentDraftGuardian',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      draftId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      position: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
      parentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      relationship: { type: DataTypes.ENUM(...RELATIONSHIPS), allowNull: true },
      fullName: { type: DataTypes.STRING(100), allowNull: true },
      mobile: { type: DataTypes.STRING(16), allowNull: true },
      email: { type: DataTypes.STRING(254), allowNull: true },
      occupation: { type: DataTypes.STRING(100), allowNull: true },
      address: { type: DataTypes.STRING(300), allowNull: true },
    },
    { tableName: 'student_draft_guardians', underscored: true },
  );

  StudentDraftGuardian.associate = (models) => {
    StudentDraftGuardian.belongsTo(models.StudentDraft, { foreignKey: 'draftId', as: 'draft' });
    StudentDraftGuardian.belongsTo(models.Parent, { foreignKey: 'parentId', as: 'parent' });
  };

  return StudentDraftGuardian;
};
