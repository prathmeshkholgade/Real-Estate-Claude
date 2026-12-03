import { DataTypes } from 'sequelize';
import { TRANSFER_REASONS } from '@real-estate/shared';

// Table: student_transfers (migration 20261203160300). A cancelled transfer stays, with its number.
// The generated column open_student_id (one transfer per student that is not cancelled) is not
// declared, so the model never writes it.
export const defineStudentTransfer = (sequelize) => {
  const StudentTransfer = sequelize.define(
    'StudentTransfer',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      studentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      lastDay: { type: DataTypes.DATEONLY, allowNull: false },
      reason: { type: DataTypes.ENUM(...TRANSFER_REASONS), allowNull: false },
      newSchool: { type: DataTypes.STRING(150), allowNull: true },
      tcNumber: { type: DataTypes.STRING(12), allowNull: true },
      confirmedByUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      cancelledAt: { type: DataTypes.DATE, allowNull: true },
      cancelledByUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    },
    { tableName: 'student_transfers', underscored: true },
  );

  StudentTransfer.associate = (models) => {
    StudentTransfer.belongsTo(models.Student, { foreignKey: 'studentId', as: 'student' });
    StudentTransfer.belongsTo(models.User, { foreignKey: 'confirmedByUserId', as: 'confirmedBy' });
    StudentTransfer.belongsTo(models.User, { foreignKey: 'cancelledByUserId', as: 'cancelledBy' });
  };

  return StudentTransfer;
};
