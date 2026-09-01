require("dotenv").config();
const Sequelize = require("sequelize");
const config = require("./config/config.js")[process.env.NODE_ENV || "development"];
console.log("Config:", JSON.stringify({user: config.username, pass: config.password ? config.password.substring(0,5) + "..." : "UNDEF", db: config.database, host: config.host}));
const s = new Sequelize(config.database, config.username, config.password, {host: config.host, dialect: "postgres", logging: false});
s.authenticate().then(() => {console.log("SEQUELIZE OK"); s.close(); process.exit(0)}).catch(e => {console.log("SEQUELIZE FAIL:", e.message); s.close(); process.exit(1)});
