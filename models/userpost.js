"use strict";
const { Model } = require("sequelize");
module.exports = (sequelize, DataTypes) => {
    class UserPost extends Model {
        static associate(models) {
            UserPost.belongsTo(models.User, {
                foreignKey: "userId",
                onDelete: "CASCADE",
            });
            UserPost.belongsTo(models.Post, {
                foreignKey: "postId",
                onDelete: "CASCADE",
            });
        }
    }
    UserPost.init(
        {
            userId: {
                type: DataTypes.INTEGER,
                allowNull: false,
                references: { model: "Users", key: "id" },
            },
            postId: {
                type: DataTypes.UUID,
                allowNull: false,
                references: { model: "Posts", key: "id" },
            },
            createdAt: {
                type: DataTypes.DATE,
                allowNull: false,
            },
            updatedAt: {
                type: DataTypes.DATE,
                allowNull: false,
            },
        },
        {
            sequelize,
            modelName: "UserPost",
        }
    );

    UserPost.beforeUpdate((instance) => {
        instance.updatedAt = new Date();
    });
    return UserPost;
};
