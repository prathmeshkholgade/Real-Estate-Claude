import { DataTypes } from 'sequelize';
import { GRADE_LEVELS } from '@real-estate/shared';

// Table: grades (migration 20261203160100). Read-only in the students module (DEC-006).
export const defineGrade = (sequelize) => {
  const Grade = sequelize.define(
    'Grade',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      level: { type: DataTypes.ENUM(...GRADE_LEVELS), allowNull: false },
    },
    { tableName: 'grades', underscored: true },
  );

  Grade.associate = (models) => {
    Grade.belongsTo(models.School, { foreignKey: 'schoolId', as: 'school' });
    Grade.hasMany(models.Section, { foreignKey: 'gradeId', as: 'sections' });
  };

  return Grade;
};
