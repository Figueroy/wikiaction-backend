"use strict";
const { Model } = require("sequelize");
module.exports = (sequelize, DataTypes) => {
    class Comment extends Model {
        static associate(models) {
            Comment.belongsTo(models.User, { foreignKey: "userId" });
            Comment.belongsTo(models.Project, { foreignKey: "projectId" });
            Comment.hasMany(models.CommentVote, {
                foreignKey: "commentId",
                onDelete: "CASCADE",
            });
        }
    }
    Comment.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
            },
            projectId: { type: DataTypes.UUID, allowNull: false },
            userId: { type: DataTypes.INTEGER, allowNull: false },
            content: { type: DataTypes.TEXT, allowNull: false },
            status: {
                type: DataTypes.ENUM("Approved", "Pending", "Rejected"),
                allowNull: false,
                defaultValue: "Approved",
            },
        },
        { sequelize, modelName: "Comment" }
    );
    return Comment;
};
