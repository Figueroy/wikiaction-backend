"use strict";

// Changement d'adresse courriel en DEUX confirmations.
//
// Faille corrigee : on pouvait declarer une adresse qu'on ne possede pas ; elle
// etait enregistree comme verifiee des la confirmation depuis l'ancienne adresse.
// Desormais :
//   1. un jeton part vers l'ANCIENNE adresse (emailChangeToken)
//   2. il declenche un SECOND jeton vers la NOUVELLE adresse (pendingEmailToken)
//   3. l'adresse ne change et n'est marquee verifiee qu'une fois le second clic
// Les deux jetons sont distincts de emailVerifyToken (verification d'inscription),
// pour que les deux parcours ne s'ecrasent plus l'un l'autre.
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn("Users", "emailChangeToken", {
            type: Sequelize.STRING(64), allowNull: true,
        });
        await queryInterface.addColumn("Users", "emailChangeTokenExpiresAt", {
            type: Sequelize.DATE, allowNull: true,
        });
        await queryInterface.addColumn("Users", "pendingEmailToken", {
            type: Sequelize.STRING(64), allowNull: true,
        });
        await queryInterface.addColumn("Users", "pendingEmailTokenExpiresAt", {
            type: Sequelize.DATE, allowNull: true,
        });
    },

    async down(queryInterface) {
        await queryInterface.removeColumn("Users", "emailChangeToken");
        await queryInterface.removeColumn("Users", "emailChangeTokenExpiresAt");
        await queryInterface.removeColumn("Users", "pendingEmailToken");
        await queryInterface.removeColumn("Users", "pendingEmailTokenExpiresAt");
    },
};
