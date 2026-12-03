import { DataTypes } from 'sequelize';

// Table: student_enrolments (migration 20261203160300): a placement in a section with its roll
// number, from startsOn until the day before endsBefore. The generated columns held_roll_number and
// open_student_id are not declared, so the model never writes them. `isSeatHeld` exists only for the
// unique index and is never shown or counted (docs/modules/students/db.md, student_enrolments).
export const defineStudentEnrolment = (sequelize) => {
  const StudentEnrolment = sequelize.define(
    'StudentEnrolment',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      studentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      sectionId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      rollNumber: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
      startsOn: { type: DataTypes.DATEONLY, allowNull: false },
      endsBefore: { type: DataTypes.DATEONLY, allowNull: true },
      isSeatHeld: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      placedByUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    },
    { tableName: 'student_enrolments', underscored: true },
  );

  StudentEnrolment.associate = (models) => {
    StudentEnrolment.belongsTo(models.Student, { foreignKey: 'studentId', as: 'student' });
    StudentEnrolment.belongsTo(models.Section, { foreignKey: 'sectionId', as: 'section' });
    StudentEnrolment.belongsTo(models.User, { foreignKey: 'placedByUserId', as: 'placedBy' });
  };

  return StudentEnrolment;
};
