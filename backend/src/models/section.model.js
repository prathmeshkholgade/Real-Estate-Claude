import { DataTypes } from 'sequelize';

// Table: sections (migration 20261203160100): one section of a grade in one academic session.
// Read-only in the students module (DEC-006).
export const defineSection = (sequelize) => {
  const Section = sequelize.define(
    'Section',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      gradeId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      academicSessionId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      name: { type: DataTypes.CHAR(1), allowNull: false },
      capacity: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 40 },
      classTeacherUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    },
    { tableName: 'sections', underscored: true },
  );

  Section.associate = (models) => {
    Section.belongsTo(models.Grade, { foreignKey: 'gradeId', as: 'grade' });
    Section.belongsTo(models.AcademicSession, {
      foreignKey: 'academicSessionId',
      as: 'academicSession',
    });
    Section.belongsTo(models.User, { foreignKey: 'classTeacherUserId', as: 'classTeacher' });
    Section.hasMany(models.StudentEnrolment, { foreignKey: 'sectionId', as: 'enrolments' });
  };

  return Section;
};
