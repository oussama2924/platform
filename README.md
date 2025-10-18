# APS Editorial Suite

> A secure, auditable, role-driven article redaction platform designed for newsrooms.

## Overview

**APS Editorial Suite** provides a comprehensive article workflow management system with five distinct user roles (Redacteur, Redacteur-Chef, CVC, Supervisor, Admin). The system guides articles through a transparent, versioned workflow: drafting, correction, validation, and broadcasting. Each article maintains a daily-reset label, full version history, and a complete audit trail.

## Key Features

✅ **Role-Based Workflow**: Five user roles with distinct permissions and scoped access  
✅ **Version Control**: Every change creates an immutable version for full traceability  
✅ **Audit Trail**: Complete flow logs capturing every state transition and action  
✅ **Daily Label System**: Automatic label generation (YYYYMMDD-NNN) with atomic counter  
✅ **Topic-Scoped Access**: Redacteurs and RCs see only their assigned topics  
✅ **Edit Locking**: Optimistic locking prevents concurrent editing conflicts  
✅ **Automatic Cleanup**: Cron job removes stale edit locks every 5 minutes  

## Architecture

### User Roles

| Role | Permissions | Scope |
|------|------------|-------|
| **Redacteur** | Create & edit own articles, submit to RC | Single topic |
| **Redacteur-Chef** | Review, correct, validate articles from Redacteurs | Single topic |
| **CVC** | Global review, correction, validation, broadcast | All topics |
| **Admin** | Full system control, user management | All |
| **Superviseur** | Read-only audit logs, password resets | All |

### Article States

```
DRAFT → SUBMITTED_TO_RC → RC_REVIEW → SUBMITTED_TO_CVC → CVC_REVIEW → READY_TO_BROADCAST → BROADCASTED
                           ↓                                 ↓
                    SENT_BACK_TO_REDACTEUR            (back to RC_REVIEW)
```

### Database Schema Improvements

**✅ Simplified User Role System**
- Removed many-to-many `aps2024_user_role` junction table
- Added `current_role_id` directly on `aps2024_users` (one role per user)
- Created `aps2024_user_role_history` for audit purposes (optional but useful)

**✅ Fixed Missing Relations**
- Added all bidirectional Prisma relations
- Created missing `aps2024_privileges` model
- Proper indexes for performance optimization

**✅ Enhanced Features**
- Edit locks with automatic cleanup
- Atomic daily label counter using PostgreSQL upsert
- Complete audit trail with flow logs

## Installation

### Prerequisites

- Node.js 18+ 
- PostgreSQL 14+
- Redis 6+

### Setup

1. **Clone and install dependencies:**

```bash
npm install
```

2. **Configure environment variables:**

```bash
cp .env.example .env
# Edit .env with your database and Redis credentials
```

3. **Initialize database:**

```bash
npx prisma migrate dev --name init
npx prisma generate
```

4. **Start the server:**

```bash
# Development
npm run dev

# Production
npm run build
npm start
```

## API Endpoints

### Article Management

#### Create Article
```http
POST /api/articles
Authorization: Required (Redacteur, Redacteur-Chef, CVC, Admin)

Body:
{
  "title": "Article Title",
  "content": "Article content...",
  "summary": "Brief summary",
  "id_topic": 1,
  "categoryIds": [1, 2, 3]
}
```

#### List Articles
```http
GET /api/articles?topicId=1&state=DRAFT&page=1&limit=20
Authorization: Required
```

#### Get Article
```http
GET /api/articles/:id
Authorization: Required
```

#### Update Article
```http
PUT /api/articles/:id
Authorization: Required (Redacteur, Redacteur-Chef, CVC, Admin)

Body:
{
  "title": "Updated Title",
  "content": "Updated content...",
  "lockToken": "uuid-lock-token",
  "changeNote": "Fixed typos"
}
```

#### Delete Article
```http
DELETE /api/articles/:id
Authorization: Required (Creator, CVC, Admin)
Note: Only DRAFT articles can be deleted
```

### Edit Locking

#### Acquire Lock
```http
POST /api/articles/:id/lock
Authorization: Required

Response:
{
  "message": "Lock acquired",
  "lockToken": "uuid-lock-token"
}
```

#### Release Lock
```http
POST /api/articles/:id/unlock
Authorization: Required

Body:
{
  "lockToken": "uuid-lock-token"
}
```

### Workflow: Redacteur

#### Submit to Redacteur-Chef
```http
POST /api/articles/:id/submit
Authorization: Required (Redacteur)

Body:
{
  "comment": "Ready for review"
}
```

### Workflow: Redacteur-Chef

#### Start Review
```http
POST /api/articles/:id/review/rc/start
Authorization: Required (Redacteur-Chef)
```

#### Send Back to Redacteur
```http
POST /api/articles/:id/review/rc/send-back
Authorization: Required (Redacteur-Chef, CVC)

Body:
{
  "comment": "Please fix the headline",
  "corrections": {
    "title": "Corrected Title",
    "content": "Corrected content..."
  }
}
```

#### Validate and Send to CVC
```http
POST /api/articles/:id/review/rc/validate
Authorization: Required (Redacteur-Chef)

Body:
{
  "comment": "Approved for CVC review"
}
```

### Workflow: CVC

#### Start CVC Review
```http
POST /api/articles/:id/review/cvc/start
Authorization: Required (CVC)
```

#### Send Back to RC
```http
POST /api/articles/:id/review/cvc/send-back
Authorization: Required (CVC)

Body:
{
  "comment": "Needs more fact-checking",
  "corrections": { ... }
}
```

#### Validate for Broadcast
```http
POST /api/articles/:id/review/cvc/validate
Authorization: Required (CVC)

Body:
{
  "comment": "Ready to broadcast"
}
```

#### Broadcast Article
```http
POST /api/articles/:id/broadcast
Authorization: Required (CVC)

Body:
{
  "medium": "website",
  "comment": "Published"
}

Response:
{
  "message": "Article broadcasted successfully",
  "article": { ... },
  "label": "20251018-001"
}
```

### Version Management

#### Restore Version
```http
POST /api/articles/:id/restore/:versionId
Authorization: Required (CVC, Admin)
```

### System Management

#### Manual Lock Cleanup
```http
POST /api/system/cleanup-locks
Authorization: Required (Admin)
```

#### Health Check
```http
GET /api/system/health
```

## How It Works

### 1. Version Creation

Every update creates a new `ArticleVersion` record:
- Incremental version numbers
- Complete snapshot of title, content, summary
- Change note and author tracking
- Linked to flow logs for full audit trail

### 2. Flow Logs

Every state transition creates an immutable `ArticleFlowLog`:
- From/to state tracking
- User who performed action
- Timestamp and optional comment
- Link to related version (if applicable)

### 3. Daily Label Generation (Atomic)

Broadcasting assigns a label like `20251018-001` using atomic PostgreSQL operations:

```sql
INSERT INTO aps2024_daily_label_counter (date, counter)
VALUES (current_date, 1)
ON CONFLICT (date) 
DO UPDATE SET counter = aps2024_daily_label_counter.counter + 1
RETURNING counter;
```

This guarantees no duplicate labels even under concurrent broadcasts.

### 4. Edit Locking

- User acquires lock with 30-minute expiration
- Lock token stored in article and `edit_locks` table
- Updates require valid lock token
- Cron job cleans expired locks every 5 minutes

### 5. Topic Access Control

- Redacteurs/RCs can only access their assigned topic
- CVC and Admin have global access
- Enforced at API level on all endpoints

## Database Transactions

Critical operations use PostgreSQL transactions for data consistency:

1. **Article Creation**: Article + Version + Categories + Flow Log
2. **Article Update**: Article + Version + Categories (optional) + Flow Log
3. **Broadcast**: Label Counter + Article Update + Broadcast Record + Flow Log
4. **Lock Cleanup**: Article Lock Clear + Lock Record Delete

## Background Jobs

### Stale Lock Cleanup

Runs every 5 minutes via `node-cron`:

```typescript
cron.schedule('*/5 * * * *', async () => {
  // Remove locks where locked_until < now()
  // Update articles and delete lock records
  // Log cleanup action to audit logs
});
```

Manual trigger available via `/api/system/cleanup-locks` (Admin only).

## Session Management

Uses `express-session` with Redis store:

```typescript
{
  userId: number;
  roleId: number;
  roleName: string;
  topicId?: number;  // For Redacteur/RC only
}
```

## Security

- Helmet.js for HTTP security headers
- CORS configuration
- Session-based authentication with Redis
- Role-based access control (RBAC)
- Input validation with express-validator
- SQL injection protection via Prisma
- Optimistic locking for concurrent edits

## Development

```bash
# Install dependencies
npm install

# Generate Prisma client
npm run prisma:generate

# Run migrations
npm run prisma:migrate

# Start development server with hot reload
npm run dev

# Build for production
npm run build

# Prisma Studio (database GUI)
npm run prisma:studio
```

## Environment Variables

```env
DATABASE_URL="postgresql://user:password@localhost:5432/aps_editorial"
REDIS_URL="redis://localhost:6379"
SESSION_SECRET="your-secret-key-change-in-production"
PORT=3000
NODE_ENV=development
CORS_ORIGIN="http://localhost:3000"
```

## Schema Changes Summary

### ✅ Improvements Made

1. **Simplified User Role**: 
   - Removed complex many-to-many `aps2024_user_role` table
   - Added `current_role_id` foreign key on users table
   - Created separate `aps2024_user_role_history` for audit trail

2. **Fixed Missing Models**:
   - Added `aps2024_privileges` model

3. **Completed Relations**:
   - All Prisma relations are now bidirectional
   - Proper naming for multiple relations on same table

4. **Performance Indexes**:
   - Topic + state composite index
   - Flow log indexes for queries
   - Broadcast label index

## License

MIT

## Support

For issues or questions, please contact the development team.
