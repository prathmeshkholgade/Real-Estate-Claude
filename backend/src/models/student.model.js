import { DataTypes } from 'sequelize';
import { BLOOD_GROUPS, GENDERS, MOTHER_TONGUES, RELIGIONS } from '@real-estate/shared';

// Table: students (migration 20261203160200). Only registered students; drafts have their own table.
// There is no status column: enrolled, leaving and left are read from dates (docs/modules/students/
// db.md, "How date rules take effect"). `version` and `guardiansVersion` are raised only by a
// compare-and-raise UPDATE ("Two people, one record"), never by instance.save().
export const defineStudent = (sequelize) => {
  const Student = sequelize.define(
    'Student',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      admissionSessionId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      admissionNumber: { type: DataTypes.STRING(20), allowNull: false },
      fullName: { type: DataTypes.STRING(100), allowNull: false },
      dateOfBirth: { type: DataTypes.DATEONLY, allowNull: false },
      gender: { type: DataTypes.ENUM(...GENDERS), allowNull: false },
      bloodGroup: { type: DataTypes.ENUM(...BLOOD_GROUPS), allowNull: true },
      nationality: { type: DataTypes.CHAR(2), allowNull: true },
      motherTongue: { type: DataTypes.ENUM(...MOTHER_TONGUES), allowNull: true },
      religion: { type: DataTypes.ENUM(...RELIGIONS), allowNull: true },
      previousSchool: { type: DataTypes.STRING(150), allowNull: true },
      medicalNote: { type: DataTypes.STRING(1000), allowNull: true },
      admissionDate: { type: DataTypes.DATEONLY, allowNull: false },
      version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
      guardiansVersion: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
      lastChangedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize.literal('CURRENT_TIMESTAMP'),
      },
      lastChangedByUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    },
    { tableName: 'students', underscored: true },
  );

  Student.associate = (models) => {
    Student.belongsTo(models.School, { foreignKey: 'schoolId', as: 'school' });
    Student.belongsTo(models.AcademicSession, {
      foreignKey: 'admissionSessionId',
      as: 'admissionSession',
    });
    Student.belongsTo(models.User, { foreignKey: 'lastChangedByUserId', as: 'lastChangedBy' });
    Student.hasMany(models.StudentGuardian, { foreignKey: 'studentId', as: 'guardians' });
    Student.hasMany(models.StudentEnrolment, { foreignKey: 'studentId', as: 'enrolments' });
    Student.hasMany(models.StudentTransfer, { foreignKey: 'studentId', as: 'transfers' });
    Student.hasMany(models.StudentDocument, { foreignKey: 'studentId', as: 'documents' });
  };

  return Student;
};
