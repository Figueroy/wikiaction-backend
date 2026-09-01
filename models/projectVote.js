"use strict";
const { Model } = require("sequelize");
module.exports = (sequelize, DataTypes) => {
    class ProjectVote extends Model {
        static associate(models) {
            ProjectVote.belongsTo(models.User, { foreignKey: "userId" });
            ProjectVote.belongsTo(models.Project, { foreignKey: "projectId" });
        }
    }
    ProjectVote.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
            },
            projectId: { type: DataTypes.UUID, allowNull: false },
            userId: { type: DataTypes.INTEGER, allowNull: false },
            value: { type: DataTypes.INTEGER, allowNull: false },
        },
        { sequelize, modelName: "ProjectVote",
          indexes: [{ unique: true, fields: ["projectId", "userId"] }]
        }
    );
    return ProjectVote;
};
