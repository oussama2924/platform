# API Examples Collection

Complete examples for all API endpoints.

## Authentication

### Login

```javascript
POST /api/auth/login
Content-Type: application/json

{
  "email": "redacteur.politics@aps.dz",
  "password": "password123"
}
```

**Response:**
```json
{
  "message": "Login successful",
  "user": {
    "id": 4,
    "username": "redacteur_politics",
    "email": "redacteur.politics@aps.dz",
    "firstName": "Jane",
    "lastName": "Writer",
    "role": "Redacteur",
    "topicId": 1
  }
}
```

### Get Current User

```javascript
GET /api/auth/me
```

### Logout

```javascript
POST /api/auth/logout
```

---

## Articles CRUD

### Create Article

```javascript
POST /api/articles
Content-Type: application/json

{
  "title": "Breaking: New Political Development",
  "content": "<p>Full article content with HTML markup...</p>",
  "summary": "Brief summary for preview",
  "id_topic": 1,
  "categoryIds": [1, 4]
}
```

**Response:**
```json
{
  "message": "Article created successfully",
  "article": {
    "id_article": 1,
    "title": "Breaking: New Political Development",
    "slug": "breaking-new-political-development-abc123",
    "state": "DRAFT",
    "created_at": "2025-10-18T10:30:00.000Z",
    "topic": {
      "id_topic": 1,
      "name": "Politics"
    },
    "created_by": {
      "username": "redacteur_politics"
    }
  }
}
```

### List Articles

```javascript
GET /api/articles?page=1&limit=20&topicId=1&state=DRAFT&search=breaking
```

**Query Parameters:**
- `page` - Page number (default: 1)
- `limit` - Items per page (default: 20)
- `topicId` - Filter by topic
- `state` - Filter by state (DRAFT, SUBMITTED_TO_RC, etc.)
- `search` - Search in title and content
- `categoryId` - Filter by category
- `authorId` - Filter by author

**Response:**
```json
{
  "articles": [
    {
      "id_article": 1,
      "title": "Breaking: New Political Development",
      "slug": "breaking-new-political-development",
      "state": "DRAFT",
      "created_at": "2025-10-18T10:30:00.000Z",
      "updated_at": "2025-10-18T10:30:00.000Z",
      "topic": { "id_topic": 1, "name": "Politics" },
      "created_by": {
        "id_user": 4,
        "username": "redacteur_politics",
        "first_name": "Jane",
        "last_name": "Writer"
      },
      "categories": [
        {
          "aps2024_categories": {
            "id_category": 1,
            "name": "Breaking News"
          }
        }
      ]
    }
  ],
  "pagination": {
    "total": 1,
    "page": 1,
    "limit": 20,
    "totalPages": 1
  }
}
```

### Get Article by ID

```javascript
GET /api/articles/1
```

**Response includes:**
- Article details
- Topic and categories
- Creator and assigned user
- Last 5 versions
- Last 10 flow logs

```json
{
  "article": {
    "id_article": 1,
    "title": "Breaking: New Political Development",
    "content": "<p>Full content...</p>",
    "state": "DRAFT",
    "versions": [
      {
        "id_version": "1",
        "version_number": 1,
        "title": "Breaking: New Political Development",
        "change_note": "Initial version",
        "created_at": "2025-10-18T10:30:00.000Z",
        "changed_by": {
          "username": "redacteur_politics"
        }
      }
    ],
    "flow_logs": [
      {
        "id_flow": "1",
        "from_state": "DRAFT",
        "to_state": "DRAFT",
        "performed_at": "2025-10-18T10:30:00.000Z",
        "comment": "Article created",
        "aps2024_users": {
          "username": "redacteur_politics"
        }
      }
    ]
  }
}
```

### Update Article

```javascript
PUT /api/articles/1
Content-Type: application/json

{
  "title": "Updated Title",
  "content": "<p>Updated content...</p>",
  "summary": "Updated summary",
  "categoryIds": [1, 2],
  "lockToken": "uuid-lock-token-from-acquire",
  "changeNote": "Fixed typos and improved clarity"
}
```

### Delete Article

```javascript
DELETE /api/articles/1
```

**Note:** Only DRAFT articles can be deleted, and only by creator, CVC, or Admin.

---

## Edit Locking

### Acquire Lock

```javascript
POST /api/articles/1/lock
```

**Response:**
```json
{
  "message": "Lock acquired",
  "lockToken": "550e8400-e29b-41d4-a716-446655440000"
}
```

**Lock expires in 30 minutes.**

### Release Lock

```javascript
POST /api/articles/1/unlock
Content-Type: application/json

{
  "lockToken": "550e8400-e29b-41d4-a716-446655440000"
}
```

---

## Workflow: Redacteur

### Submit to Redacteur-Chef

```javascript
POST /api/articles/1/submit
Content-Type: application/json

{
  "comment": "Article ready for review"
}
```

**Transitions:** DRAFT → SUBMITTED_TO_RC

**Response:**
```json
{
  "message": "Article submitted to Redacteur-Chef",
  "article": {
    "id_article": 1,
    "state": "SUBMITTED_TO_RC",
    "assigned_to": {
      "username": "rc_politics"
    }
  }
}
```

---

## Workflow: Redacteur-Chef

### Start Review

```javascript
POST /api/articles/1/review/rc/start
```

**Transitions:** SUBMITTED_TO_RC → RC_REVIEW

### Send Back to Redacteur

```javascript
POST /api/articles/1/review/rc/send-back
Content-Type: application/json

{
  "comment": "Please improve the headline and add more sources",
  "corrections": {
    "title": "Corrected Headline",
    "content": "<p>Content with inline corrections...</p>"
  }
}
```

**Transitions:** RC_REVIEW → SENT_BACK_TO_REDACTEUR

**Notes:**
- `corrections` is optional - if provided, creates a new version
- Article is reassigned to original creator

### Validate and Send to CVC

```javascript
POST /api/articles/1/review/rc/validate
Content-Type: application/json

{
  "comment": "Article approved, sending to CVC"
}
```

**Transitions:** RC_REVIEW → SUBMITTED_TO_CVC

---

## Workflow: CVC

### Start CVC Review

```javascript
POST /api/articles/1/review/cvc/start
```

**Transitions:** SUBMITTED_TO_CVC → CVC_REVIEW

### Send Back to RC

```javascript
POST /api/articles/1/review/cvc/send-back
Content-Type: application/json

{
  "comment": "Needs fact-checking on paragraph 3",
  "corrections": {
    "content": "<p>Content with CVC corrections...</p>"
  }
}
```

**Transitions:** CVC_REVIEW → RC_REVIEW

### Validate for Broadcast

```javascript
POST /api/articles/1/review/cvc/validate
Content-Type: application/json

{
  "comment": "Article validated, ready for publication"
}
```

**Transitions:** CVC_REVIEW → READY_TO_BROADCAST

### Broadcast Article

```javascript
POST /api/articles/1/broadcast
Content-Type: application/json

{
  "medium": "website",
  "comment": "Published to main website"
}
```

**Transitions:** READY_TO_BROADCAST → BROADCASTED

**Response:**
```json
{
  "message": "Article broadcasted successfully",
  "article": {
    "id_article": 1,
    "state": "BROADCASTED",
    "is_broadcasted": true,
    "label": "20251018-001",
    "published_at": "2025-10-18T14:30:00.000Z"
  },
  "broadcast": {
    "id_broadcast": "1",
    "label": "20251018-001",
    "broadcasted_at": "2025-10-18T14:30:00.000Z",
    "medium": "website"
  },
  "label": "20251018-001"
}
```

**Label Format:** `YYYYMMDD-NNN`
- Date resets daily
- Counter increments atomically
- Guaranteed unique per day

---

## Version Management

### Restore Previous Version

```javascript
POST /api/articles/1/restore/5
```

**Only CVC and Admin can restore versions.**

**Response:**
```json
{
  "message": "Version restored successfully",
  "article": {
    "id_article": 1,
    "title": "Title from version 5",
    "content": "Content from version 5..."
  }
}
```

**Creates a new version documenting the restore action.**

---

## System Management

### Manual Lock Cleanup

```javascript
POST /api/system/cleanup-locks
```

**Admin only.** Removes all expired locks.

**Response:**
```json
{
  "message": "Cleanup completed",
  "locksCleared": 3
}
```

### Health Check

```javascript
GET /api/system/health
```

**Response:**
```json
{
  "status": "ok",
  "timestamp": "2025-10-18T14:30:00.000Z"
}
```

---

## Complete Workflow Example (JavaScript)

```javascript
const API_BASE = 'http://localhost:3000/api';

// Helper function
async function apiCall(endpoint, method = 'GET', body = null) {
  const options = {
    method,
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include', // Important for cookies
  };
  
  if (body) options.body = JSON.stringify(body);
  
  const response = await fetch(`${API_BASE}${endpoint}`, options);
  return response.json();
}

// 1. Login as Redacteur
await apiCall('/auth/login', 'POST', {
  email: 'redacteur.politics@aps.dz',
  password: 'password123',
});

// 2. Create article
const { article } = await apiCall('/articles', 'POST', {
  title: 'Breaking News',
  content: '<p>Article content...</p>',
  id_topic: 1,
  categoryIds: [1],
});

const articleId = article.id_article;

// 3. Acquire lock
const { lockToken } = await apiCall(`/articles/${articleId}/lock`, 'POST');

// 4. Update article
await apiCall(`/articles/${articleId}`, 'PUT', {
  title: 'Breaking News - Updated',
  content: '<p>Updated content...</p>',
  lockToken,
  changeNote: 'Added more details',
});

// 5. Release lock
await apiCall(`/articles/${articleId}/unlock`, 'POST', { lockToken });

// 6. Submit to RC
await apiCall(`/articles/${articleId}/submit`, 'POST', {
  comment: 'Ready for review',
});

// 7. Login as RC
await apiCall('/auth/login', 'POST', {
  email: 'rc.politics@aps.dz',
  password: 'password123',
});

// 8. Review and validate
await apiCall(`/articles/${articleId}/review/rc/start`, 'POST');
await apiCall(`/articles/${articleId}/review/rc/validate`, 'POST', {
  comment: 'Approved',
});

// 9. Login as CVC
await apiCall('/auth/login', 'POST', {
  email: 'cvc@aps.dz',
  password: 'password123',
});

// 10. Review and broadcast
await apiCall(`/articles/${articleId}/review/cvc/start`, 'POST');
await apiCall(`/articles/${articleId}/review/cvc/validate`, 'POST', {
  comment: 'Ready to broadcast',
});

const { label } = await apiCall(`/articles/${articleId}/broadcast`, 'POST', {
  medium: 'website',
});

console.log(`Article broadcasted with label: ${label}`);
// Output: Article broadcasted with label: 20251018-001
```

---

## Error Responses

### 401 Unauthorized

```json
{
  "error": "Unauthorized - Please login"
}
```

### 403 Forbidden

```json
{
  "error": "Forbidden - Insufficient permissions",
  "required": ["CVC"],
  "current": "Redacteur"
}
```

### 400 Bad Request

```json
{
  "error": "Article must be in DRAFT state to submit"
}
```

### 423 Locked

```json
{
  "error": "Article is currently being edited by another user"
}
```

### 404 Not Found

```json
{
  "error": "Article not found"
}
```

### 500 Internal Server Error

```json
{
  "error": "Failed to create article"
}
```

---

## Notes

- All endpoints (except login/health) require authentication
- Session cookies must be sent with each request
- Lock tokens are UUIDs valid for 30 minutes
- Daily label counter resets at midnight
- All state transitions are logged in flow_logs
- All updates create new versions
