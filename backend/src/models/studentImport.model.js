import { DataTypes } from 'sequelize';
import { STUDENT_IMPORT_STATUSES } from '@real-estate/shared';
import { asciiChar } from './types.js';

// Table: student_imports (migration 20261203160600): one CSV import, its progress and result.
export const defineStudentImport = (sequelize) => {
  const StudentImport = sequelize.define(
    'StudentImport',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      academicSessionId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      createdByUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      fileName: { type: DataTypes.STRING(255), allowNull: false },
      storageKey: { type: asciiChar(36), allowNull: true }, // NULL = the CSV was deleted
      status: {
        type: DataTypes.ENUM(...STUDENT_IMPORT_STATUSES),
        allowNull: false,
        defaultValue: 'checking',
      },
      totalRows: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: true },
      processedRows: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: false, defaultValue: 0 },
      importedRows: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: false, defaultValue: 0 },
      claimedUntil: { type: DataTypes.DATE, allowNull: true },
      checkedAt: { type: DataTypes.DATE, allowNull: true },
      finishedAt: { type: DataTypes.DATE, allowNull: true },
    },
    { tableName: 'student_imports', underscored: true },
  );

  StudentImport.associate = (models) => {
    StudentImport.belongsTo(models.School, { foreignKey: 'schoolId', as: 'school' });
    StudentImport.belongsTo(models.AcademicSession, {
      foreignKey: 'academicSessionId',
      as: 'academicSession',
    });
    StudentImport.belongsTo(models.User, { foreignKey: 'createdByUserId', as: 'createdBy' });
    StudentImport.hasMany(models.StudentImportError, { foreignKey: 'importId', as: 'errors' });
  };

  return StudentImport;
};
