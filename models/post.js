"use strict";
const { Model } = require("sequelize");
module.exports = (sequelize, DataTypes) => {
    class Post extends Model {
        /**
         * Helper method for defining associations.
         * This method is not a part of Sequelize lifecycle.
         * The `models/index` file will call this method automatically.
         */
        static associate(models) {
            // A Post belongs to one User
            Post.belongsTo(models.User, {
                foreignKey: "userId", // Foreign key in the Post model
            });
            // A Post belongs to one Project
            Post.belongsTo(models.Project, {
                foreignKey: "projectId", // Foreign key in the Post model
                onDelete: "CASCADE", // Cascade delete actions when a project is deleted
            });
            // A Post can have many Users that approve it (many-to-many)
            Post.belongsToMany(models.User, {
                through: "UserPost", // Join table for the many-to-many relationship
                foreignKey: "postId", // Foreign key in the join table referencing Post
                onDelete: "CASCADE", // Cascade delete the entries when an post is deleted
            });
        }
    }
    Post.init(
        {
            id: {
                type: DataTypes.UUID,
                primaryKey: true,
                allowNull: false,
            },
            userId: {
                // Foreign key for the User who created the post
                type: DataTypes.INTEGER,
                allowNull: false,
                references: { model: "Users", key: "id" }, // References the Users table
            },
            projectId: {
                type: DataTypes.UUID,
                allowNull: false,
                references: { model: "Projects", key: "id" }, // References the Projects table
            },
            content: { type: DataTypes.TEXT, allowNull: false },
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
            modelName: "Post",
        }
    );

    // Before update hook to handle updatedAt
    Post.beforeUpdate((post) => {
        post.updatedAt = new Date();
    });

    return Post;
};
