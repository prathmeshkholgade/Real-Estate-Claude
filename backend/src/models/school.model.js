import { DataTypes } from 'sequelize';

// Table: schools (migration 20261130120000). Branding is public on purpose (AUTH-BR-30).
export const defineSchool = (sequelize) => {
  const School = sequelize.define(
    'School',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      slug: { type: DataTypes.STRING(63), allowNull: false, unique: 'uq_schools_slug' },
      code: { type: DataTypes.STRING(10), allowNull: false, unique: 'uq_schools_code' },
      name: { type: DataTypes.STRING(150), allowNull: false },
      shortName: { type: DataTypes.STRING(30), allowNull: false },
      logoPath: { type: DataTypes.STRING(255), allowNull: true },
      primaryColor: { type: DataTypes.CHAR(7), allowNull: false, defaultValue: '#1F6FEB' },
      portalDescription: { type: DataTypes.STRING(300), allowNull: true },
      accessNote: { type: DataTypes.STRING(300), allowNull: true },
      timeZone: { type: DataTypes.STRING(64), allowNull: false, defaultValue: 'Asia/Kolkata' },
      status: {
        type: DataTypes.ENUM('active', 'inactive'),
        allowNull: false,
        defaultValue: 'active',
      },
    },
    { tableName: 'schools', underscored: true },
  );

  School.associate = (models) => {
    School.hasMany(models.AcademicSession, { foreignKey: 'schoolId', as: 'academicSessions' });
    School.hasMany(models.User, { foreignKey: 'schoolId', as: 'users' });
  };

  return School;
};
