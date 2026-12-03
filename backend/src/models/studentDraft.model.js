import { DataTypes } from 'sequelize';
import { BLOOD_GROUPS, GENDERS, MOTHER_TONGUES } from '@real-estate/shared';

// Table: student_drafts (migration 20261203160400): a saved registration that is not finished. Only
// the name is required. `version` is raised only by a compare-and-raise UPDATE
// (docs/modules/students/db.md, "Two people, one record"), never by instance.save().
export const defineStudentDraft = (sequelize) => {
  const StudentDraft = sequelize.define(
    'StudentDraft',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      academicSessionId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      fullName: { type: DataTypes.STRING(100), allowNull: false },
      dateOfBirth: { type: DataTypes.DATEONLY, allowNull: true },
      gender: { type: DataTypes.ENUM(...GENDERS), allowNull: true },
      bloodGroup: { type: DataTypes.ENUM(...BLOOD_GROUPS), allowNull: true },
      nationality: { type: DataTypes.CHAR(2), allowNull: true },
      motherTongue: { type: DataTypes.ENUM(...MOTHER_TONGUES), allowNull: true },
      previousSchool: { type: DataTypes.STRING(150), allowNull: true },
      gradeId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      sectionId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      originalsVerified: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
      lastChangedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize.literal('CURRENT_TIMESTAMP'),
      },
      lastChangedByUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    },
    { tableName: 'student_drafts', underscored: true },
  );

  StudentDraft.associate = (models) => {
    StudentDraft.belongsTo(models.School, { foreignKey: 'schoolId', as: 'school' });
    StudentDraft.belongsTo(models.AcademicSession, {
      foreignKey: 'academicSessionId',
      as: 'academicSession',
    });
    StudentDraft.belongsTo(models.Grade, { foreignKey: 'gradeId', as: 'grade' });
    StudentDraft.belongsTo(models.Section, { foreignKey: 'sectionId', as: 'section' });
    StudentDraft.belongsTo(models.User, { foreignKey: 'lastChangedByUserId', as: 'lastChangedBy' });
    StudentDraft.hasMany(models.StudentDraftGuardian, { foreignKey: 'draftId', as: 'guardians' });
    StudentDraft.hasMany(models.StudentDocument, { foreignKey: 'draftId', as: 'documents' });
  };

  return StudentDraft;
};
