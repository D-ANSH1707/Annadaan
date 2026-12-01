FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY Prisma ./Prisma
COPY tsconfig.json ./
COPY src ./src
RUN npx prisma generate --schema Prisma/schema.prisma && npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=build /app/dist ./dist
COPY --from=build /app/Prisma ./Prisma
EXPOSE 5000
CMD ["sh", "-c", "npx prisma db push --schema Prisma/schema.prisma && node dist/Prisma/seed.js && node dist/src/server.js"]
