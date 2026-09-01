const { Sequelize } = require("sequelize");

const sequelize = new Sequelize(
    "wikiaction_db",
    "wikiaction_user_new",
    "WAuser@123",
    {
        host: "localhost",
        dialect: "postgres",
    }
);

async function testConnection() {
    try {
        await sequelize.authenticate();
        console.log("✅ Connected to PostgreSQL successfully!");
    } catch (error) {
        console.error("❌ Connection failed:", error.message);
    } finally {
        await sequelize.close();
    }
}

testConnection();
