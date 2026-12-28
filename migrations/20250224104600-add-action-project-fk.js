"use strict";

// Clé étrangère Actions.projectId -> Projects.id.
//
// Pourquoi cette migration existe séparément : `20250224103747-create-action`
// posait la contrainte directement, alors que la table `Projects` n'est créée
// qu'à `20250224104514`, soit une migration PLUS TARD. Sur une base neuve, la
// construction échouait sur « relation "Projects" does not exist » : personne ne
// pouvait installer Wikiaction de zéro. La contrainte est donc posée ici, une
// fois les deux tables présentes.
//
// Elle est écrite pour être idempotente et tolérante, parce qu'elle peut tomber
// sur deux situations très différentes :
//   - une base neuve, construite par les migrations : la contrainte n'existe pas ;
//   - une base existante, construite par `sequelize.sync()` : la contrainte existe
//     déjà (sous un nom possiblement différent) et il ne faut surtout pas échouer.
module.exports = {
    async up(queryInterface, Sequelize) {
        const [lignes] = await queryInterface.sequelize.query(
            `SELECT con.conname
               FROM pg_constraint con
               JOIN pg_class rel ON rel.oid = con.conrelid
              WHERE rel.relname = 'Actions' AND con.contype = 'f'`
        );
        if (lignes.length) {
            console.log(`Actions : ${lignes.length} contrainte(s) de clé étrangère déjà présente(s), rien à faire.`);
            return;
        }
        await queryInterface.addConstraint("Actions", {
            fields: ["projectId"],
            type: "foreign key",
            name: "fk_actions_project",
            references: { table: "Projects", field: "id" },
            onDelete: "CASCADE",
            onUpdate: "CASCADE",
        });
    },

    async down(queryInterface) {
        const [lignes] = await queryInterface.sequelize.query(
            `SELECT con.conname
               FROM pg_constraint con
               JOIN pg_class rel ON rel.oid = con.conrelid
              WHERE rel.relname = 'Actions' AND con.conname = 'fk_actions_project'`
        );
        if (lignes.length) {
            await queryInterface.removeConstraint("Actions", "fk_actions_project");
        }
    },
};
