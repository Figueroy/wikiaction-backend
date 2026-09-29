"use strict";

// Bloc « Données et méthode » des projets (29 sept 2026).
//
//   Projects.dataMethod   TEXT, facultatif, sans limite de longueur
//
// Pourquoi ce bloc : les tableaux, chiffres et calculs (couts unitaires, ordres
// de grandeur par bioregion, methodes de calcul du seuil) encombraient la prose
// du probleme et de la solution, qui sont affichees cote a cote. Les sortir dans
// un bloc replie garde la mise en page lisible sans rien supprimer.
//
// Mesure a l'appui : sur les 134 projets, une limite d'ecriture a 1500 caracteres
// aurait coupe 17 081 caracteres dont 55 % de prose (verifie par Jev : sur 17
// portions, 7 de la prose pure, 6 des melanges, 4 des donnees). D'ou la decision
// d'un plafond d'AFFICHAGE sur la prose, et d'un bloc de donnees sans limite.
//
// Aucune suppression : tous les projets existants ont dataMethod a NULL, donc
// le bloc ne s'affiche pas tant qu'il n'est pas rempli.
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn("Projects", "dataMethod", {
            type: Sequelize.TEXT,
            allowNull: true,
        });
    },

    async down(queryInterface) {
        await queryInterface.removeColumn("Projects", "dataMethod");
    },
};
