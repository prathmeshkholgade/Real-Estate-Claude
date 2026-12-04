import { DataTypes } from 'sequelize';
import { SCHOOL_COUNTERS } from '@real-estate/shared';

// Table: school_counters (migration 20261203160200): the last admission or TC number given, per
// school and year (0 = none yet). Raised only with an UPDATE inside the transaction that uses the
// number; the row is made before it (docs/modules/students/db.md, "Giving a number").
export const defineSchoolCounter = (sequelize) => {
  const SchoolCounter = sequelize.define(
    'SchoolCounter',
    {
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true },
      counter: { type: DataTypes.ENUM(...SCHOOL_COUNTERS), primaryKey: true },
      year: { type: DataTypes.SMALLINT.UNSIGNED, primaryKey: true },
      lastNumber: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: false },
    },
    { tableName: 'school_counters', underscored: true },
  );

  SchoolCounter.associate = (models) => {
    SchoolCounter.belongsTo(models.School, { foreignKey: 'schoolId', as: 'school' });
  };

  return SchoolCounter;
};
