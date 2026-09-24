require("dotenv").config();

const config = {
    development: {
        username: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
        host: process.env.DB_HOST,
        dialect: "postgres",
        // Pool releve de 5 (defaut Sequelize) a 20 : la base autorise 100 connexions.
        // Mesure : 20 requetes simultanees sur /project/listData -> mediane 1.9 s avec
        // le pool a 5 ; au-dela d'une poignee de visiteurs simultanes les requetes font
        // la queue. min:2 evite de repayer une connexion a chaque requete.
        pool: { max: 20, min: 2, acquire: 60000, idle: 10000 },
    },
    production: {
        use_env_variable: "DATABASE_URL",
        dialect: "postgres",
        dialectOptions: {
            ssl: {
                require: true,
                rejectUnauthorized: false,
            },
        },
        pool: { max: 20, min: 2, acquire: 60000, idle: 10000 },
    },
};

module.exports = config;
