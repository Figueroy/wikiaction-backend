"use strict";
const { Model } = require("sequelize");
module.exports = (sequelize, DataTypes) => {
    class CommentVote extends Model {
        static associate(models) {
            CommentVote.belongsTo(models.User, { foreignKey: "userId" });
            CommentVote.belongsTo(models.Comment, { foreignKey: "commentId" });
        }
    }
    CommentVote.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
            },
            commentId: { type: DataTypes.INTEGER, allowNull: false },
            userId: { type: DataTypes.INTEGER, allowNull: false },
            value: { type: DataTypes.INTEGER, allowNull: false }, // 1 for upvote, -1 for downvote
        },
        { sequelize, modelName: "CommentVote" }
    );
    return CommentVote;
};
