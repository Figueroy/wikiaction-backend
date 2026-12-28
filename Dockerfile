# Image du backend Wikiaction pour une installation autonome.
#
# Pourquoi ce fichier existe : jusqu'ici, faire tourner Wikiaction demandait de
# connaître Railway et sa configuration. Sans image reproductible, reprendre le
# projet après la disparition du fondateur était théorique.
#
#   docker build -t wikiaction-backend .
#   docker run --env-file .env -p 3000:3000 wikiaction-backend
#
# sequelize-cli est installé globalement : c'est lui qui applique les migrations
# (`sequelize-cli db:migrate`), et il doit donc être présent dans l'image finale,
# pas seulement au moment de la construction.

FROM node:22-alpine

# openssl : requis par pg/bcrypt sur alpine. curl : sonde de sante du conteneur.
RUN apk add --no-cache openssl curl

WORKDIR /app

# Les dépendances d'abord : la couche est réutilisée tant que package.json ne bouge pas.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm install --no-save sequelize-cli@6

COPY . .

# Ne tourne pas en root : un conteneur qui n'écrit nulle part n'a pas besoin des droits root.
RUN addgroup -S wikiaction && adduser -S wikiaction -G wikiaction && chown -R wikiaction:wikiaction /app
USER wikiaction

ENV NODE_ENV=development
EXPOSE 3000

# /health existait déjà dans le code : on s'en sert plutôt que d'en inventer un.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD curl -fsS "http://127.0.0.1:${PORT:-3000}/health" || exit 1

CMD ["node", "index.js"]
