import { DataTypes } from 'sequelize';

// Table: academic_sessions (migration 20261130120002). The generated column current_school_id
// (one current session per school) is not declared, so the model never writes it.
export const defineAcademicSession = (sequelize) => {
  const AcademicSession = sequelize.define(
    'AcademicSession',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      name: { type: DataTypes.STRING(20), allowNull: false },
      startsOn: { type: DataTypes.DATEONLY, allowNull: false },
      endsOn: { type: DataTypes.DATEONLY, allowNull: false },
      isCurrent: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    { tableName: 'academic_sessions', underscored: true },
  );

  AcademicSession.associate = (models) => {
    AcademicSession.belongsTo(models.School, { foreignKey: 'schoolId', as: 'school' });
  };

  return AcademicSession;
};
