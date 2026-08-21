# Backend NestJS - Portal de Notícias IA
# Stage 1: Build
FROM node:20-alpine AS builder

WORKDIR /app

# Copiar package.json e instalar dependências
COPY package*.json ./
# RUN npm ci --only=production
RUN npm ci 
# Copiar código fonte e compilar
COPY . .
RUN npm run build

# Stage 2: Production
FROM node:20-alpine AS production

WORKDIR /app

# Criar diretório para dados persistentes
RUN mkdir -p /app/data

# Copiar dependências de produção
# COPY --from=builder /app/node_modules ./node_modules
# COPY --from=builder /app/dist ./dist
# COPY --from=builder /app/package.json ./
COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist

# Expor porta
EXPOSE 8000

# Comando para iniciar
CMD ["node", "dist/main"]
