# Everfit Workout Logging API — API Specification

**Document:** REST API Specification  
**Version:** 1.0  
**Status:** Approved  
**Last Updated:** 2026-12-23 (reconciled against live controllers, DTOs, and `GlobalExceptionFilter`)

---

## 1. General Conventions

### 1.1. Base URL & Versioning
- **Base Path:** `/api/v1`
- **Content-Type:** `application/json`
- **Authentication:** Out of scope for v1; `userId` (`UUID v4`) is supplied via path or request body parameters.

### 1.2. Data Formats
- **Identifiers:** `UUID v4` (e.g., `550e8400-e29b-41d4-a716-446655440000`).
- **Timestamps:** ISO-8601 UTC strings (e.g., `2026-12-21T08:00:00.000Z`). Inputs with timezone offsets (e.g., `2026-12-21T15:00:00+07:00`) are normalized to UTC.
- **Weights:** Stored internally as `NUMERIC(12,4)` in `kg`. History and personal-record display values are rounded to 2 decimal places. `POST /api/v1/workouts` returns `weightKg` with up to 4 decimal places (`toFixed(4)`). Supported units in v1: `kg`, `lb` (case-insensitive on input, normalized to lowercase in responses).

### 1.3. Standard Headers
| Header | Direction | Description |
|---|---|---|
| `Idempotency-Key` | Request (Optional on `POST /workouts`) | Client-generated unique key, 1–128 characters matching `/^[A-Za-z0-9._:-]+$/`, to safely retry bulk workout creation. Invalid keys return `400 IDEMPOTENCY_KEY_INVALID`. |
| `X-Idempotency-Replay` | Response | Set to `true` when `POST /api/v1/workouts` replays a previously completed idempotent request. |
| `X-Request-Id` | Request / Response | Correlation ID for structured Pino logging and error tracing. Auto-generated if omitted. |

### 1.4. Standard Error Envelope
All non-2xx responses follow a consistent JSON structure:

```json
{
  "statusCode": 422,
  "error": "Unprocessable Entity",
  "code": "INVALID_EXERCISE_WEIGHT",
  "errorCode": "INVALID_EXERCISE_WEIGHT",
  "message": "Weighted exercise 'Barbell Bench Press' requires weight > 0.",
  "details": [
    {
      "field": "exercises[0].sets[0].weight",
      "reason": "Expected weight > 0 for WEIGHTED exercise"
    }
  ],
  "requestId": "req_01JFW8X9K2M4N6P8Q0R2S4T6",
  "timestamp": "2026-12-21T08:15:30.123Z",
  "path": "/api/v1/workouts"
}
```

`code` and `errorCode` carry the same application code. `path` is the request URL. Production `500`/`503` responses hide stack traces, SQL text, and Prisma metadata.

### 1.5. Limits & Abuse Protection
- **Rate Limiting:** Global `@nestjs/throttler` guard, default `RATE_LIMIT_MAX=100` requests per `RATE_LIMIT_TTL_MS=60000`. Exceeding returns `429 RATE_LIMIT_EXCEEDED`. `GET /health` and `GET /api/v1/health` are excluded (`@SkipThrottle()`).
- **Payload Limits:** Max request body `BODY_LIMIT` (default `1mb`), max `50` exercises per session, max `50` sets per exercise. Oversized bodies return `413 PAYLOAD_TOO_LARGE`.
- **Swagger:** `GET /api/docs` is served only when `NODE_ENV` is not `production`. In production the route returns `404`.

---

## 2. Health Check

### `GET /health` and `GET /api/v1/health`
Verifies application and PostgreSQL connectivity. Both paths share one handler and skip rate limiting.

**Response `200 OK`:**
```json
{
  "status": "ok",
  "database": "up",
  "timestamp": "2026-12-21T08:00:00.000Z"
}
```

**Response `503 Service Unavailable`:** same body with `"status": "error"` and `"database": "down"`. The error envelope is not used for this handler; it returns the health payload and sets HTTP `503`.

---

## 3. Exercise Catalog Endpoints

### `GET /api/v1/exercises`
Lists active exercises from the controlled catalog with their muscle-group mappings.

**Query Parameters:**
| Param | Type | Required | Description |
|---|---|---|---|
| `search` | `string` | No | Case-insensitive partial match on exercise `name` (max 150 chars). A `pg_trgm` GIN index exists on `exercises.name`; the live query uses Prisma `contains` with `mode: 'insensitive'`. |
| `muscleGroup` | `string` | No | Filter by muscle group `code` (e.g., `CHEST`) or `UUID`. |
| `exerciseType` | `string` | No | Filter by `WEIGHTED` or `BODYWEIGHT`. |

**Response `200 OK`:**
```json
{
  "data": [
    {
      "id": "a1b2c3d4-e5f6-4789-abcd-1234567890ab",
      "code": "BARBELL_BENCH_PRESS",
      "name": "Barbell Bench Press",
      "exerciseType": "WEIGHTED",
      "isActive": true,
      "muscleGroups": [
        { "code": "CHEST", "name": "Chest", "role": "PRIMARY" },
        { "code": "TRICEPS", "name": "Triceps", "role": "SECONDARY" },
        { "code": "SHOULDERS", "name": "Shoulders", "role": "SECONDARY" }
      ]
    }
  ]
}
```

### `GET /api/v1/muscle-groups`
Lists all active muscle groups.

**Response `200 OK`:**
```json
{
  "data": [
    {
      "id": "b1b2c3d4-e5f6-4789-abcd-1234567890ab",
      "code": "CHEST",
      "name": "Chest",
      "isActive": true
    }
  ]
}
```

---

## 4. Workout Logging Endpoints

### `POST /api/v1/workouts`
Creates a workout session containing one or more exercises and sets in a single atomic transaction. Updates `personal_records` and appends `personal_record_history` when new PRs are achieved.

**Headers:**
- `Idempotency-Key` *(optional, recommended)*: e.g., `wk-20261221-user123-001`

**Request Body:**
> **Exercise Resolution:** Each item in `exercises` must specify at least one of `exerciseId`, `exerciseCode`, or `exerciseName` (case-insensitive exact match against active catalog `name`/`code`). Unknown or inactive exercises return `422 Unprocessable Entity`.

```json
{
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "workoutDate": "2026-12-21T08:00:00+07:00",
  "sourceType": "MANUAL",
  "exercises": [
    {
      "exerciseCode": "BARBELL_BENCH_PRESS",
      "sets": [
        { "reps": 10, "weight": 135, "unit": "lb" },
        { "reps": 8, "weight": 155, "unit": "lb" }
      ]
    },
    {
      "exerciseCode": "PUSH_UP",
      "sets": [
        { "reps": 25, "weight": 0, "unit": "kg" },
        { "reps": 20, "weight": 0, "unit": "kg" }
      ]
    }
  ]
}
```

**Response `201 Created`:**
```json
{
  "id": "9f8e7d6c-5b4a-4321-8765-abcdef123456",
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "workoutDate": "2026-12-21T01:00:00.000Z",
  "sourceType": "MANUAL",
  "createdAt": "2026-12-21T01:05:12.400Z",
  "exercises": [
    {
      "id": "11111111-2222-4333-8444-555555555555",
      "exerciseId": "a1b2c3d4-e5f6-4789-abcd-1234567890ab",
      "exerciseCode": "BARBELL_BENCH_PRESS",
      "exerciseName": "Barbell Bench Press",
      "exerciseType": "WEIGHTED",
      "position": 1,
      "sets": [
        {
          "id": "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
          "setNumber": 1,
          "reps": 10,
          "originalWeight": 135,
          "originalUnit": "lb",
          "weightKg": 61.235
        },
        {
          "id": "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
          "setNumber": 2,
          "reps": 8,
          "originalWeight": 155,
          "originalUnit": "lb",
          "weightKg": 70.3068
        }
      ]
    }
  ],
  "newPersonalRecords": [
    {
      "exerciseId": "a1b2c3d4-e5f6-4789-abcd-1234567890ab",
      "metricType": "MAX_WEIGHT",
      "value": 70.31,
      "unit": "kg",
      "achievedAt": "2026-12-21T01:00:00.000Z"
    }
  ],
  "anomaliesFlagged": []
}
```

**Idempotency Behavior:**
- Same `(userId, Idempotency-Key)` + identical payload $\rightarrow$ returns cached `201` response body without creating a duplicate session, and sets `X-Idempotency-Replay: true`.
- Same `(userId, Idempotency-Key)` + different payload $\rightarrow$ `409 Conflict` (`IDEMPOTENCY_KEY_PAYLOAD_MISMATCH`).
- Same `(userId, Idempotency-Key)` while the original request is still processing $\rightarrow$ `409 Conflict` (`IDEMPOTENCY_KEY_IN_PROGRESS`).
- Payload hashes are SHA-256 of the canonical request body and compared with `timingSafeEqual`.

Anomaly flags (`WEIGHT_SPIKE`, `EXCESSIVE_SETS`, `EXCESSIVE_REPS`, `HIGH_FREQUENCY_LOGGING`) may appear in `anomaliesFlagged`. They do not reject the write.

---

### `DELETE /api/v1/workouts/:sessionId`
Soft-deletes a workout session, invalidates associated `personal_record_history` entries, and transactionally recomputes affected `personal_records` snapshots.

**Request Body *(optional)*:**
```json
{
  "deletedBy": "550e8400-e29b-41d4-a716-446655440000",
  "deletionReason": "Logged wrong weight by mistake"
}
```

**Response `200 OK`:**
```json
{
  "id": "9f8e7d6c-5b4a-4321-8765-abcdef123456",
  "deletedAt": "2026-12-21T02:00:00.000Z",
  "recomputedPersonalRecords": [
    {
      "exerciseId": "a1b2c3d4-e5f6-4789-abcd-1234567890ab",
      "metricType": "MAX_WEIGHT",
      "status": "RECOMPUTED",
      "newBestValueKg": 65.0
    }
  ]
}
```

---

## 5. Workout History Endpoint

### `GET /api/v1/users/:userId/workouts`
Returns paginated active workout sessions (`deleted_at IS NULL`) ordered deterministically by `(workout_date DESC, id DESC)`.

**Query Parameters:**
| Param | Type | Required | Default | Description |
|---|---|---|---|---|
| `exerciseName` | `string` | No | — | Case-insensitive partial match against `exercise_name_snapshot` (uses `pg_trgm` GIN index). |
| `muscleGroup` | `string` | No | — | Filter by muscle group `code` (e.g., `CHEST`) or `UUID`. |
| `fromDate` | `string` | No | — | Inclusive start boundary. Date-only values use `startOfUtcDay` (`00:00:00.000Z`). |
| `toDate` | `string` | No | — | Inclusive end boundary. Date-only values use the half-open window `[startOfUtcDay, nextUtcDayStart)` (`workout_date < nextUtcDayStart`). Timestamp values are inclusive (`workout_date <= toDate`). |
| `unit` | `string` | No | `kg` | Target display unit (`kg`, `lb`, etc.). Converts `weight_kg` via `UnitConversionRegistry`. |
| `limit` | `integer` | No | `20` | Page size (`1` to `100`). |
| `cursor` | `string` | No | — | Opaque Base64URL-encoded JSON cursor `{ "workoutDate": "...", "id": "..." }`. |

**Response `200 OK` (with data):**
```json
{
  "data": [
    {
      "id": "9f8e7d6c-5b4a-4321-8765-abcdef123456",
      "workoutDate": "2026-12-21T01:00:00.000Z",
      "sourceType": "MANUAL",
      "exercises": [
        {
          "id": "11111111-2222-4333-8444-555555555555",
          "exerciseId": "a1b2c3d4-e5f6-4789-abcd-1234567890ab",
          "exerciseName": "Barbell Bench Press",
          "exerciseType": "WEIGHTED",
          "position": 1,
          "sets": [
            {
              "setNumber": 1,
              "reps": 10,
              "weight": 135,
              "unit": "lb",
              "originalWeight": 135,
              "originalUnit": "lb"
            }
          ]
        }
      ]
    }
  ],
  "pagination": {
    "limit": 20,
    "hasMore": true,
    "nextCursor": "eyJ3b3Jrb3V0RGF0ZSI6IjIwMjYtMTItMjFUMDE6MDA6MDAuMDAwWiIsImlkIjoiOWY4ZTdkNmMtNWI0YS00MzIxLTg3NjUtYWJjZGVmMTIzNDU2In0"
  },
  "message": null
}
```

**Response `200 OK` (no matching data):**
```json
{
  "data": [],
  "pagination": {
    "limit": 20,
    "hasMore": false,
    "nextCursor": null
  },
  "message": "No workout sessions found for the specified filters."
}
```

---

## 6. Personal Records Endpoints

### `GET /api/v1/users/:userId/personal-records`
Returns current active PR snapshots directly from `personal_records`.

**Query Parameters:**
| Param | Type | Required | Default | Description |
|---|---|---|---|---|
| `exerciseId` | `UUID` | No | — | Filter by specific exercise ID. |
| `exerciseCode` | `string` | No | — | Filter by exercise code (e.g., `BARBELL_BENCH_PRESS`). |
| `unit` | `string` | No | `kg` | Target display unit for weight-based metrics (`MAX_WEIGHT`, `ESTIMATED_1RM`, `MAX_SET_VOLUME`). |

**Response `200 OK`:**
```json
{
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "displayUnit": "kg",
  "records": [
    {
      "exerciseId": "a1b2c3d4-e5f6-4789-abcd-1234567890ab",
      "exerciseCode": "BARBELL_BENCH_PRESS",
      "exerciseName": "Barbell Bench Press",
      "exerciseType": "WEIGHTED",
      "metrics": {
        "MAX_WEIGHT": {
          "value": 100.0,
          "unit": "kg",
          "achievedAt": "2026-12-10T08:00:00.000Z",
          "sourceSessionId": "9f8e7d6c-5b4a-4321-8765-abcdef123456",
          "sourceSetId": "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff"
        },
        "MAX_SET_VOLUME": {
          "value": 800.0,
          "unit": "kg_reps",
          "achievedAt": "2026-12-05T08:00:00.000Z",
          "sourceSessionId": "8a7b6c5d-4e3f-4210-9876-fedcba654321",
          "sourceSetId": "cccccccc-dddd-4eee-8fff-000000000000"
        },
        "ESTIMATED_1RM": {
          "value": 116.67,
          "unit": "kg",
          "achievedAt": "2026-12-10T08:00:00.000Z",
          "sourceSessionId": "9f8e7d6c-5b4a-4321-8765-abcdef123456",
          "sourceSetId": "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff"
        }
      }
    }
  ],
  "message": null
}
```

When no matching snapshots exist, the handler returns `200` with `"records": null` and `"message": "No personal records found for the specified filters."`.

---

### `GET /api/v1/users/:userId/personal-records/history`
Returns the append-only PR milestone progression from `personal_record_history` (`invalidated_at IS NULL` by default).

**Query Parameters:** `exerciseId` (required), `metricType` (optional), `unit` (default `kg`), `includeInvalidated` (default `false`).

---

### `GET /api/v1/users/:userId/personal-records/compare`
Compares **Period-Best** performance for a given user and exercise across two time ranges (e.g., this month vs. last month).

**Query Parameters:**
| Param | Type | Required | Description |
|---|---|---|---|
| `exerciseId` | `UUID` | Yes | Target exercise ID. |
| `currentFrom` | `string` | Yes | ISO-8601 start of current period. |
| `currentTo` | `string` | Yes | ISO-8601 end of current period. |
| `previousFrom` | `string` | Yes | ISO-8601 start of baseline/previous period. |
| `previousTo` | `string` | Yes | ISO-8601 end of baseline/previous period. |
| `unit` | `string` | No | Target display unit (default `kg`). |

**Response `200 OK`:**
```json
{
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "exerciseId": "a1b2c3d4-e5f6-4789-abcd-1234567890ab",
  "exerciseName": "Barbell Bench Press",
  "displayUnit": "kg",
  "currentPeriod": { "from": "2026-12-01T00:00:00.000Z", "to": "2026-12-31T23:59:59.999Z" },
  "previousPeriod": { "from": "2026-11-01T00:00:00.000Z", "to": "2026-11-30T23:59:59.999Z" },
  "comparison": {
    "MAX_WEIGHT": {
      "current": { "value": 100.0, "achievedAt": "2026-12-10T08:00:00.000Z", "sourceSessionId": "..." },
      "previous": { "value": 95.0, "achievedAt": "2026-11-20T08:00:00.000Z", "sourceSessionId": "..." },
      "delta": 5.0,
      "deltaPercent": 5.26,
      "isAllTimePR": true
    },
    "MAX_SET_VOLUME": {
      "current": { "value": 800.0, "achievedAt": "2026-12-05T08:00:00.000Z", "sourceSessionId": "..." },
      "previous": { "value": 760.0, "achievedAt": "2026-11-18T08:00:00.000Z", "sourceSessionId": "..." },
      "delta": 40.0,
      "deltaPercent": 5.26,
      "isAllTimePR": true
    },
    "ESTIMATED_1RM": {
      "current": { "value": 116.67, "achievedAt": "2026-12-10T08:00:00.000Z", "sourceSessionId": "..." },
      "previous": { "value": 110.83, "achievedAt": "2026-11-20T08:00:00.000Z", "sourceSessionId": "..." },
      "delta": 5.84,
      "deltaPercent": 5.27,
      "isAllTimePR": true
    }
  },
  "message": null
}
```

---

## 7. Error Code Reference

| HTTP Status | Application Code | Description |
|---|---|---|
| `400` | `VALIDATION_ERROR` | Missing/malformed fields, invalid UUID, invalid ISO-8601 date, `reps <= 0`, `weight < 0`, empty `exercises`/`sets`. |
| `400` | `UNSUPPORTED_UNIT` | Weight unit not registered in `UnitConversionRegistry`. |
| `400` | `INVALID_CURSOR` | Malformed or tampered pagination cursor. |
| `400` | `INVALID_DATE_RANGE` | `fromDate` is after `toDate`. |
| `400` | `IDEMPOTENCY_KEY_INVALID` | `Idempotency-Key` is empty, longer than 128 characters, or contains characters outside `/^[A-Za-z0-9._:-]+$/`. |
| `404` | `WORKOUT_SESSION_NOT_FOUND` | Session ID does not exist or is already soft-deleted. |
| `409` | `IDEMPOTENCY_KEY_PAYLOAD_MISMATCH` | `Idempotency-Key` reused with a different request payload. |
| `409` | `IDEMPOTENCY_KEY_IN_PROGRESS` | `Idempotency-Key` is already processing for this user. |
| `413` | `PAYLOAD_TOO_LARGE` | Request body exceeds `BODY_LIMIT`. |
| `422` | `EXERCISE_NOT_FOUND_OR_INACTIVE` | Referenced exercise is not in the active controlled catalog. |
| `422` | `INVALID_EXERCISE_WEIGHT` | `WEIGHTED` exercise with `weight = 0` or `BODYWEIGHT` exercise with `weight > 0`. |
| `429` | `RATE_LIMIT_EXCEEDED` | Client exceeded configured request rate limit. |
| `500` | `INTERNAL_SERVER_ERROR` | Unexpected server error (stack trace hidden in production, logged with `requestId`). |
| `503` | `SERVICE_UNAVAILABLE` | Service unavailable. Health checks that fail the PostgreSQL ping return the health payload with HTTP `503` rather than this envelope. |