import { DataTypes } from 'sequelize';

// Table: student_import_errors (migration 20261203160600): one value to fix. Rows are never updated.
export const defineStudentImportError = (sequelize) => {
  const StudentImportError = sequelize.define(
    'StudentImportError',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      importId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      rowInFile: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: false },
      studentName: { type: DataTypes.STRING(210), allowNull: true },
      columnName: { type: DataTypes.STRING(30), allowNull: false },
      valueInFile: { type: DataTypes.STRING(255), allowNull: true },
      message: { type: DataTypes.STRING(500), allowNull: false },
    },
    { tableName: 'student_import_errors', underscored: true, updatedAt: false },
  );

  StudentImportError.associate = (models) => {
    StudentImportError.belongsTo(models.StudentImport, { foreignKey: 'importId', as: 'import' });
  };

  return StudentImportError;
};
