# Quick Start Guide

## Prerequisites

- Node.js 18+
- PostgreSQL 14+
- Redis 6+

## Installation

### 1. Install Dependencies

```bash
npm install
```

### 2. Setup Environment

```bash
cp .env.example .env
```

Edit `.env` with your configuration:

```env
DATABASE_URL="postgresql://user:password@localhost:5432/aps_editorial"
REDIS_URL="redis://localhost:6379"
SESSION_SECRET="your-secret-key-change-in-production"
PORT=3000
NODE_ENV=development
```

### 3. Initialize Database

```bash
# Generate Prisma client
npm run prisma:generate

# Run migrations
npm run prisma:migrate

# Seed sample data
npm run prisma:seed
```

The seed creates:
- 5 roles (Redacteur, Redacteur-Chef, CVC, Superviseur, Admin)
- 7 privileges
- 4 topics (Politics, Economy, Sports, Culture)
- 4 categories (Breaking News, Investigation, Opinion, Analysis)
- 4 sample users (see credentials below)

### 4. Start Server

```bash
# Development mode (with hot reload)
npm run dev

# Production mode
npm run build
npm start
```

Server runs on `http://localhost:3000`

## Sample Credentials

After seeding, you can login with:

```
Admin:     admin@aps.dz / password123
CVC:       cvc@aps.dz / password123
RC:        rc.politics@aps.dz / password123
Redacteur: redacteur.politics@aps.dz / password123
```

## Testing the API

### 1. Login

```bash
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "redacteur.politics@aps.dz",
    "password": "password123"
  }' \
  -c cookies.txt
```

### 2. Create Article

```bash
curl -X POST http://localhost:3000/api/articles \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -d '{
    "title": "Breaking: New Political Development",
    "content": "Article content here...",
    "summary": "Brief summary",
    "id_topic": 1,
    "categoryIds": [1]
  }'
```

### 3. Acquire Edit Lock

```bash
curl -X POST http://localhost:3000/api/articles/1/lock \
  -b cookies.txt
```

Response:
```json
{
  "message": "Lock acquired",
  "lockToken": "uuid-here"
}
```

### 4. Update Article

```bash
curl -X PUT http://localhost:3000/api/articles/1 \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -d '{
    "title": "Updated Title",
    "content": "Updated content...",
    "lockToken": "uuid-from-previous-step",
    "changeNote": "Fixed typos"
  }'
```

### 5. Submit to Redacteur-Chef

```bash
curl -X POST http://localhost:3000/api/articles/1/submit \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -d '{
    "comment": "Ready for review"
  }'
```

### 6. Login as RC and Review

```bash
# Login as RC
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "rc.politics@aps.dz",
    "password": "password123"
  }' \
  -c cookies-rc.txt

# Start review
curl -X POST http://localhost:3000/api/articles/1/review/rc/start \
  -b cookies-rc.txt

# Validate and send to CVC
curl -X POST http://localhost:3000/api/articles/1/review/rc/validate \
  -H "Content-Type: application/json" \
  -b cookies-rc.txt \
  -d '{
    "comment": "Approved for CVC review"
  }'
```

### 7. Login as CVC and Broadcast

```bash
# Login as CVC
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "cvc@aps.dz",
    "password": "password123"
  }' \
  -c cookies-cvc.txt

# Start review
curl -X POST http://localhost:3000/api/articles/1/review/cvc/start \
  -b cookies-cvc.txt

# Validate for broadcast
curl -X POST http://localhost:3000/api/articles/1/review/cvc/validate \
  -H "Content-Type: application/json" \
  -b cookies-cvc.txt \
  -d '{
    "comment": "Ready to broadcast"
  }'

# Broadcast
curl -X POST http://localhost:3000/api/articles/1/broadcast \
  -H "Content-Type: application/json" \
  -b cookies-cvc.txt \
  -d '{
    "medium": "website",
    "comment": "Published"
  }'
```

Response:
```json
{
  "message": "Article broadcasted successfully",
  "article": { ... },
  "label": "20251018-001"
}
```

## Complete Workflow Example

```bash
#!/bin/bash

# 1. Login as Redacteur
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "redacteur.politics@aps.dz", "password": "password123"}' \
  -c cookies-red.txt

# 2. Create article
ARTICLE_ID=$(curl -s -X POST http://localhost:3000/api/articles \
  -H "Content-Type: application/json" \
  -b cookies-red.txt \
  -d '{
    "title": "Test Article",
    "content": "Content here...",
    "id_topic": 1,
    "categoryIds": [1]
  }' | jq -r '.article.id_article')

echo "Created article ID: $ARTICLE_ID"

# 3. Submit to RC
curl -X POST http://localhost:3000/api/articles/$ARTICLE_ID/submit \
  -H "Content-Type: application/json" \
  -b cookies-red.txt \
  -d '{"comment": "Ready for review"}'

# 4. Login as RC and validate
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "rc.politics@aps.dz", "password": "password123"}' \
  -c cookies-rc.txt

curl -X POST http://localhost:3000/api/articles/$ARTICLE_ID/review/rc/start \
  -b cookies-rc.txt

curl -X POST http://localhost:3000/api/articles/$ARTICLE_ID/review/rc/validate \
  -H "Content-Type: application/json" \
  -b cookies-rc.txt \
  -d '{"comment": "Approved"}'

# 5. Login as CVC and broadcast
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "cvc@aps.dz", "password": "password123"}' \
  -c cookies-cvc.txt

curl -X POST http://localhost:3000/api/articles/$ARTICLE_ID/review/cvc/start \
  -b cookies-cvc.txt

curl -X POST http://localhost:3000/api/articles/$ARTICLE_ID/review/cvc/validate \
  -H "Content-Type: application/json" \
  -b cookies-cvc.txt \
  -d '{"comment": "Ready"}'

curl -X POST http://localhost:3000/api/articles/$ARTICLE_ID/broadcast \
  -H "Content-Type: application/json" \
  -b cookies-cvc.txt \
  -d '{"medium": "website"}'

echo "Article broadcasted successfully!"
```

## Monitoring

### Health Check

```bash
curl http://localhost:3000/api/system/health
```

### Manual Lock Cleanup (Admin)

```bash
curl -X POST http://localhost:3000/api/system/cleanup-locks \
  -b cookies-admin.txt
```

### View Database (Prisma Studio)

```bash
npm run prisma:studio
```

Opens GUI at `http://localhost:5555`

## Troubleshooting

### Redis Connection Error

Make sure Redis is running:
```bash
redis-cli ping
# Should return: PONG
```

### Database Connection Error

Check PostgreSQL is running and credentials are correct:
```bash
psql -U user -d aps_editorial -c "SELECT 1"
```

### Session Not Persisting

- Make sure cookies are being saved and sent with requests
- Check Redis connection
- Verify `SESSION_SECRET` is set in `.env`

## Next Steps

1. Customize roles and privileges in `prisma/seed.ts`
2. Add more topics and categories
3. Implement frontend application
4. Configure production environment
5. Set up monitoring and logging
6. Configure backup strategy

## Support

For issues, check the main README.md or contact the development team.
