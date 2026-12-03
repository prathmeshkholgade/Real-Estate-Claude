import { DataTypes } from 'sequelize';
import { DOCUMENT_FILE_TYPES, DOCUMENT_TYPES } from '@real-estate/shared';
import { asciiChar } from './types.js';

// Table: student_documents (migration 20261203160500). The row belongs to a student, to a draft, or
// to nobody yet (temporary upload, STU-BR-71). createdAt is the upload time. The generated column
// report_card_key is not declared, so the model never writes it. `storageKey` (the name of the file
// on disk) is never sent to the browser.
export const defineStudentDocument = (sequelize) => {
  const StudentDocument = sequelize.define(
    'StudentDocument',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      studentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      draftId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      documentType: { type: DataTypes.ENUM(...DOCUMENT_TYPES), allowNull: false },
      reportCardYear: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: true },
      storageKey: { type: asciiChar(36), allowNull: false },
      fileName: { type: DataTypes.STRING(255), allowNull: false },
      fileType: { type: DataTypes.ENUM(...DOCUMENT_FILE_TYPES), allowNull: false },
      sizeBytes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      uploadedByUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      verifiedAt: { type: DataTypes.DATE, allowNull: true },
      verifiedByUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    },
    { tableName: 'student_documents', underscored: true },
  );

  StudentDocument.associate = (models) => {
    StudentDocument.belongsTo(models.School, { foreignKey: 'schoolId', as: 'school' });
    StudentDocument.belongsTo(models.Student, { foreignKey: 'studentId', as: 'student' });
    StudentDocument.belongsTo(models.StudentDraft, { foreignKey: 'draftId', as: 'draft' });
    StudentDocument.belongsTo(models.User, { foreignKey: 'uploadedByUserId', as: 'uploadedBy' });
    StudentDocument.belongsTo(models.User, { foreignKey: 'verifiedByUserId', as: 'verifiedBy' });
  };

  return StudentDocument;
};
