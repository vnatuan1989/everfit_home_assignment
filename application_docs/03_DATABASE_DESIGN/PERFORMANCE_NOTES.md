# Everfit Workout Logging API — Performance Notes

**Document:** Phase 6 `EXPLAIN (ANALYZE, BUFFERS)` measurements  
**Status:** Evidence from live Docker PostgreSQL 16  
**Measured:** 2026-12-23  
**Schema under test:** deployed P03 indexes, unmodified

---

## 1. Environment

| Item | Value |
|---|---|
| Database | PostgreSQL 16.16 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit |
| Image | `postgres:16-alpine` via local Docker Compose, bound to `127.0.0.1:5432` |
| Host | Local Windows Docker, not a dedicated benchmark machine |
| Node.js | v26.13.1 |
| Heavy user | `bbbbbbbb-0000-4000-8000-000000000001` |
| Bench exercise | `BARBELL_BENCH_PRESS` (`b284a0af-5183-4343-b145-4e53cb564773`) |
| Dataset generator | `npm run bench:seed` completed in ~26.9 s wall clock |
| Query runner | `npm run bench:explain` (`ANALYZE` + `EXPLAIN (ANALYZE, BUFFERS)`) |

These timings are local-Docker measurements. Absolute milliseconds will move on different disks, CPU, and cache warmth. Plan shape, chosen indexes, and buffer counts are the durable evidence.

The generator truncates every `workout_date` / `created_at` value to UTC milliseconds before insert. That matches the P07 history cursor, which serializes `Date` as millisecond ISO-8601. PostgreSQL `TIMESTAMPTZ` can store microseconds; seeding outside the API without truncation would make keyset predicates such as `workout_date = '2026-06-25 06:09:42.296+00'` miss rows whose stored fraction is `42.296xxx`.

---

## 2. Seeded row counts

Benchmark UUID namespace `bbbbbbbb-...` only. Catalog seed (`exercises`, `muscle_groups`) was already present.

| Table | Rows |
|---|---:|
| `workout_sessions` | 5012 |
| `workout_exercises` | 15036 |
| `workout_sets` | 60144 |
| `personal_records` | 630 |
| `personal_record_history` | 4245 |
| Soft-deleted sessions | 250 |

Population: 30 users; heavy users with 1100 and 1000 sessions; 28 regular users with 104 sessions; 3 exercises × 4 sets per session; both `WEIGHTED` and `BODYWEIGHT`; both `kg` and `lb` origins; ~5% soft-deleted sessions.

---

## 3. Query summary

Buffer hits/reads are taken from the top plan node. No query reported `shared read`, so every measured access was a cache hit after `ANALYZE`.

| Query | Top scan / join node | Planning ms | Execution ms | Shared hits / reads | Result rows |
|---|---|---:|---:|---|---:|
| Q1a History `ILIKE '%bench%'` page 1 | `Index Scan` `idx_ws_user_date_id_active` + Nested Loop Semi Join | 0.783 | 0.310 | 104 / 0 | 21 |
| Q1b History `ILIKE '%bench%'` deep cursor | `Index Scan` `idx_ws_user_date_id_active` + keyset filter | 0.904 | 0.353 | 104 / 0 | 21 |
| Q2 History muscle group `CHEST` | `Index Scan` `idx_ws_user_date_id_active` + Nested Loop Semi Join | 2.064 | 0.403 | 201 / 0 | 21 |
| Q3a `batchLoadChildren` exercises | `Index Only Scan` `idx_ws_user_date_id_active` | 0.712 | 0.545 | 66 / 0 | 60 |
| Q3b `batchLoadChildren` sets | `Index Scan` `idx_wset_session` + `Index Only Scan` `idx_ws_user_date_id_active` | 1.231 | 0.669 | 61 / 0 | 240 |
| Q4a PR snapshots by user | `Bitmap Heap Scan` `personal_records` via `uq_pr_user_exercise_metric` | 0.412 | 0.108 | 6 / 0 | 21 |
| Q4b PR snapshots by user + exercise | `Index Scan` `uq_pr_user_exercise_metric` | 0.088 | 0.071 | 3 / 0 | 3 |
| Q5 PR progression history | `Index Scan` `idx_prh_user_ex_metric_date` | 0.824 | 0.205 | 20 / 0 | 56 |
| Q6a Period-best 30-day window | `Index Only Scan Backward` `idx_ws_user_date_id_active` + Merge Semi Join | 0.410 | 0.406 | 16 / 0 | 109 |
| Q6b Full-history rebuild scan | `Index Only Scan Backward` `idx_ws_user_date_id_active` + Hash Semi Join | 0.431 | 1.526 | 51 / 0 | 660 |
| Q7 Anomaly `MAX(weight_kg)` baseline | `Seq Scan` `workout_exercises` + Nested Loop to `workout_sets` | 1.488 | 10.086 | 2331 / 0 | 1 |
| Q8 High-frequency `COUNT(*)` | `Seq Scan` `workout_sessions` | 0.163 | 0.499 | 64 / 0 | 1 (`COUNT=0`) |

All eight production query families finished under 11 ms on this dataset. Q7 is the clear outlier.

---

## 4. Unmodified `EXPLAIN (ANALYZE, BUFFERS)` output

### Q1a — Workout history exerciseName ILIKE + UTC date range + cursor page 1

```
Limit  (cost=0.57..58.70 rows=21 width=31) (actual time=0.046..0.251 rows=21 loops=1)
  Buffers: shared hit=104
  ->  Nested Loop Semi Join  (cost=0.57..1736.15 rows=627 width=31) (actual time=0.046..0.222 rows=21 loops=1)
        Buffers: shared hit=104
        ->  Index Scan using idx_ws_user_date_id_active on workout_sessions ws  (cost=0.28..237.36 rows=1045 width=31) (actual time=0.026..0.039 rows=33 loops=1)
              Index Cond: ((user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid) AND (workout_date >= '2026-01-01 00:00:00+00'::timestamp with time zone) AND (workout_date < '2026-07-01 00:00:00+00'::timestamp with time zone))
              Buffers: shared hit=4
        ->  Index Scan using uq_we_session_position on workout_exercises we  (cost=0.29..1.43 rows=1 width=16) (actual time=0.005..0.005 rows=1 loops=33)
              Index Cond: (workout_session_id = ws.id)
              Filter: ((exercise_name_snapshot)::text ~~* '%bench%'::text)
              Rows Removed by Filter: 2
              Buffers: shared hit=100
Planning:
  Buffers: shared hit=30
Planning Time: 0.783 ms
Execution Time: 0.310 ms
```

### Q1b — Workout history exerciseName ILIKE deep cursor page

```
Limit  (cost=0.57..60.41 rows=21 width=31) (actual time=0.093..0.264 rows=21 loops=1)
  Buffers: shared hit=104
  ->  Nested Loop Semi Join  (cost=0.57..1733.11 rows=608 width=31) (actual time=0.092..0.260 rows=21 loops=1)
        Buffers: shared hit=104
        ->  Index Scan using idx_ws_user_date_id_active on workout_sessions ws  (cost=0.28..245.19 rows=1014 width=31) (actual time=0.029..0.039 rows=33 loops=1)
              Index Cond: ((user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid) AND (workout_date >= '2026-01-01 00:00:00+00'::timestamp with time zone) AND (workout_date < '2026-07-01 00:00:00+00'::timestamp with time zone))
              Filter: ((workout_date < '2026-06-25 06:09:42.296+00'::timestamp with time zone) OR ((workout_date = '2026-06-25 06:09:42.296+00'::timestamp with time zone) AND (id < 'bbbbbbbb-0001-4000-8000-00000000042a'::uuid)))
              Rows Removed by Filter: 33
              Buffers: shared hit=4
        ->  Index Scan using uq_we_session_position on workout_exercises we  (cost=0.29..1.46 rows=1 width=16) (actual time=0.005..0.005 rows=1 loops=33)
              Index Cond: (workout_session_id = ws.id)
              Filter: ((exercise_name_snapshot)::text ~~* '%bench%'::text)
              Rows Removed by Filter: 2
              Buffers: shared hit=100
Planning:
  Buffers: shared hit=35
Planning Time: 0.904 ms
Execution Time: 0.353 ms
```

Note: Q1b reused the page-1 `nextCursor` (`workoutDate` `2026-06-25 06:09:42.296+00`, `id` `bbbbbbbb-0001-4000-8000-00000000042a`). This measurement is history page 2, not the deep tail of the heavy user's history.

### Q2 — Workout history muscleGroup filter + date range

```
Limit  (cost=1.88..55.22 rows=21 width=31) (actual time=0.133..0.303 rows=21 loops=1)
  Buffers: shared hit=201
  ->  Nested Loop Semi Join  (cost=1.88..1932.14 rows=760 width=31) (actual time=0.132..0.300 rows=21 loops=1)
        Buffers: shared hit=201
        ->  Index Scan using idx_ws_user_date_id_active on workout_sessions ws  (cost=0.28..237.36 rows=1045 width=31) (actual time=0.015..0.020 rows=25 loops=1)
              Index Cond: ((user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid) AND (workout_date >= '2026-01-01 00:00:00+00'::timestamp with time zone) AND (workout_date < '2026-07-01 00:00:00+00'::timestamp with time zone))
              Buffers: shared hit=4
        ->  Hash Join  (cost=1.60..3.21 rows=1 width=16) (actual time=0.011..0.011 rows=1 loops=25)
              Hash Cond: (emg.muscle_group_id = mg.id)
              Buffers: shared hit=197
              ->  Nested Loop  (cost=0.42..2.00 rows=8 width=32) (actual time=0.005..0.009 rows=4 loops=25)
                    Buffers: shared hit=196
                    ->  Index Scan using uq_we_session_position on workout_exercises we  (cost=0.29..1.42 rows=3 width=32) (actual time=0.002..0.002 rows=2 loops=25)
                          Index Cond: (workout_session_id = ws.id)
                          Buffers: shared hit=76
                    ->  Index Only Scan using pk_exercise_muscle_groups on exercise_muscle_groups emg  (cost=0.14..0.17 rows=2 width=32) (actual time=0.002..0.002 rows=2 loops=60)
                          Index Cond: (exercise_id = we.exercise_id)
                          Heap Fetches: 112
                          Buffers: shared hit=120
              ->  Hash  (cost=1.17..1.17 rows=1 width=16) (actual time=0.022..0.022 rows=1 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                    Buffers: shared hit=1
                    ->  Seq Scan on muscle_groups mg  (cost=0.00..1.17 rows=1 width=16) (actual time=0.008..0.013 rows=1 loops=1)
                          Filter: (is_active AND (lower((code)::text) = 'chest'::text))
                          Rows Removed by Filter: 10
                          Buffers: shared hit=1
Planning:
  Buffers: shared hit=140
Planning Time: 2.064 ms
Execution Time: 0.403 ms
```

### Q3a — batchLoadChildren workout_exercises with workout_sessions filter

```
Sort  (cost=291.97..292.00 rows=13 width=71) (actual time=0.463..0.467 rows=60 loops=1)
  Sort Key: we.workout_session_id, we."position"
  Sort Method: quicksort  Memory: 30kB
  Buffers: shared hit=66
  ->  Hash Join  (cost=174.78..291.73 rows=13 width=71) (actual time=0.129..0.376 rows=60 loops=1)
        Hash Cond: (ws.id = we.workout_session_id)
        Buffers: shared hit=60
        ->  Index Only Scan using idx_ws_user_date_id_active on workout_sessions ws  (cost=0.28..110.57 rows=1045 width=16) (actual time=0.021..0.177 rows=1045 loops=1)
              Index Cond: (user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid)
              Heap Fetches: 0
              Buffers: shared hit=15
        ->  Hash  (cost=173.75..173.75 rows=60 width=71) (actual time=0.099..0.099 rows=60 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 15kB
              Buffers: shared hit=45
              ->  Index Scan using uq_we_session_position on workout_exercises we  (cost=0.29..173.75 rows=60 width=71) (actual time=0.038..0.076 rows=60 loops=1)
                    Index Cond: (workout_session_id = ANY ('{bbbbbbbb-0001-4000-8000-00000000044b,bbbbbbbb-0001-4000-8000-00000000044a,bbbbbbbb-0001-4000-8000-000000000448,bbbbbbbb-0001-4000-8000-000000000446,bbbbbbbb-0001-4000-8000-000000000445,bbbbbbbb-0001-4000-8000-000000000443,bbbbbbbb-0001-4000-8000-000000000441,bbbbbbbb-0001-4000-8000-000000000440,bbbbbbbb-0001-4000-8000-00000000043e,bbbbbbbb-0001-4000-8000-00000000043c,bbbbbbbb-0001-4000-8000-00000000043b,bbbbbbbb-0001-4000-8000-000000000439,bbbbbbbb-0001-4000-8000-000000000437,bbbbbbbb-0001-4000-8000-000000000436,bbbbbbbb-0001-4000-8000-000000000434,bbbbbbbb-0001-4000-8000-000000000432,bbbbbbbb-0001-4000-8000-000000000431,bbbbbbbb-0001-4000-8000-00000000042f,bbbbbbbb-0001-4000-8000-00000000042d,bbbbbbbb-0001-4000-8000-00000000042c}'::uuid[]))
                    Buffers: shared hit=45
Planning:
  Buffers: shared hit=23
Planning Time: 0.712 ms
Execution Time: 0.545 ms
```

### Q3b — batchLoadChildren workout_sets with workout_sessions filter

```
Sort  (cost=214.67..214.80 rows=50 width=50) (actual time=0.557..0.568 rows=240 loops=1)
  Sort Key: ws.workout_exercise_id, ws.set_number
  Sort Method: quicksort  Memory: 43kB
  Buffers: shared hit=61
  ->  Hash Join  (cost=123.92..213.26 rows=50 width=50) (actual time=0.365..0.486 rows=240 loops=1)
        Hash Cond: (ws.workout_session_id = sess.id)
        Buffers: shared hit=61
        ->  Index Scan using idx_wset_session on workout_sets ws  (cost=0.29..89.00 rows=240 width=50) (actual time=0.024..0.085 rows=240 loops=1)
              Index Cond: (workout_session_id = ANY ('{bbbbbbbb-0001-4000-8000-00000000044b,bbbbbbbb-0001-4000-8000-00000000044a,bbbbbbbb-0001-4000-8000-000000000448,bbbbbbbb-0001-4000-8000-000000000446,bbbbbbbb-0001-4000-8000-000000000445,bbbbbbbb-0001-4000-8000-000000000443,bbbbbbbb-0001-4000-8000-000000000441,bbbbbbbb-0001-4000-8000-000000000440,bbbbbbbb-0001-4000-8000-00000000043e,bbbbbbbb-0001-4000-8000-00000000043c,bbbbbbbb-0001-4000-8000-00000000043b,bbbbbbbb-0001-4000-8000-000000000439,bbbbbbbb-0001-4000-8000-000000000437,bbbbbbbb-0001-4000-8000-000000000436,bbbbbbbb-0001-4000-8000-000000000434,bbbbbbbb-0001-4000-8000-000000000432,bbbbbbbb-0001-4000-8000-000000000431,bbbbbbbb-0001-4000-8000-00000000042f,bbbbbbbb-0001-4000-8000-00000000042d,bbbbbbbb-0001-4000-8000-00000000042c}'::uuid[]))
              Buffers: shared hit=46
        ->  Hash  (cost=110.57..110.57 rows=1045 width=16) (actual time=0.329..0.329 rows=1045 loops=1)
              Buckets: 2048  Batches: 1  Memory Usage: 65kB
              Buffers: shared hit=15
              ->  Index Only Scan using idx_ws_user_date_id_active on workout_sessions sess  (cost=0.28..110.57 rows=1045 width=16) (actual time=0.020..0.175 rows=1045 loops=1)
                    Index Cond: (user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid)
                    Heap Fetches: 0
                    Buffers: shared hit=15
Planning:
  Buffers: shared hit=102
Planning Time: 1.231 ms
Execution Time: 0.669 ms
```

### Q4a — PR snapshot read by user_id and is_active

```
Sort  (cost=18.57..18.63 rows=21 width=62) (actual time=0.066..0.068 rows=21 loops=1)
  Sort Key: exercise_id, metric_type
  Sort Method: quicksort  Memory: 26kB
  Buffers: shared hit=6
  ->  Bitmap Heap Scan on personal_records pr  (cost=4.44..18.11 rows=21 width=62) (actual time=0.018..0.022 rows=21 loops=1)
        Recheck Cond: (user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid)
        Filter: is_active
        Heap Blocks: exact=1
        Buffers: shared hit=3
        ->  Bitmap Index Scan on uq_pr_user_exercise_metric  (cost=0.00..4.43 rows=21 width=0) (actual time=0.013..0.013 rows=21 loops=1)
              Index Cond: (user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid)
              Buffers: shared hit=2
Planning:
  Buffers: shared hit=28
Planning Time: 0.412 ms
Execution Time: 0.108 ms
```

### Q4b — PR snapshot read by user_id, exercise_id, and is_active

```
Index Scan using uq_pr_user_exercise_metric on personal_records pr  (cost=0.28..11.84 rows=3 width=62) (actual time=0.034..0.036 rows=3 loops=1)
  Index Cond: ((user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid) AND (exercise_id = 'b284a0af-5183-4343-b145-4e53cb564773'::uuid))
  Filter: is_active
  Buffers: shared hit=3
Planning Time: 0.088 ms
Execution Time: 0.071 ms
```

### Q5 — PR progression history for user and exercise

```
Limit  (cost=77.47..77.59 rows=46 width=46) (actual time=0.167..0.174 rows=56 loops=1)
  Buffers: shared hit=20
  ->  Sort  (cost=77.47..77.59 rows=46 width=46) (actual time=0.166..0.169 rows=56 loops=1)
        Sort Key: achieved_at DESC, id DESC
        Sort Method: quicksort  Memory: 29kB
        Buffers: shared hit=20
        ->  Index Scan using idx_prh_user_ex_metric_date on personal_record_history prh  (cost=0.28..76.20 rows=46 width=46) (actual time=0.023..0.110 rows=56 loops=1)
              Index Cond: ((user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid) AND (exercise_id = 'b284a0af-5183-4343-b145-4e53cb564773'::uuid))
              Buffers: shared hit=17
Planning:
  Buffers: shared hit=78
Planning Time: 0.824 ms
Execution Time: 0.205 ms
```

### Q6a — Period-best compare active sessions over a 30-day window

```
Sort  (cost=264.25..264.51 rows=103 width=24) (actual time=0.291..0.296 rows=109 loops=1)
  Sort Key: ws.workout_date, ws.id
  Sort Method: quicksort  Memory: 30kB
  Buffers: shared hit=16
  ->  Merge Semi Join  (cost=26.82..260.81 rows=103 width=24) (actual time=0.201..0.271 rows=109 loops=1)
        Merge Cond: (ws.id = we.workout_session_id)
        Buffers: shared hit=16
        ->  Sort  (cost=26.54..26.97 rows=172 width=24) (actual time=0.075..0.085 rows=174 loops=1)
              Sort Key: ws.id
              Sort Method: quicksort  Memory: 33kB
              Buffers: shared hit=6
              ->  Index Only Scan Backward using idx_ws_user_date_id_active on workout_sessions ws  (cost=0.28..20.15 rows=172 width=24) (actual time=0.016..0.044 rows=174 loops=1)
                    Index Cond: ((user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid) AND (workout_date >= '2026-05-01 00:00:00+00'::timestamp with time zone) AND (workout_date < '2026-05-31 00:00:00+00'::timestamp with time zone))
                    Heap Fetches: 0
                    Buffers: shared hit=6
        ->  Index Only Scan using idx_we_exercise_session on workout_exercises we  (cost=0.29..224.86 rows=3007 width=16) (actual time=0.028..0.114 rows=548 loops=1)
              Index Cond: (exercise_id = 'b284a0af-5183-4343-b145-4e53cb564773'::uuid)
              Heap Fetches: 28
              Buffers: shared hit=10
Planning:
  Buffers: shared hit=13
Planning Time: 0.410 ms
Execution Time: 0.406 ms
```

### Q6b — Soft-delete rebuild full-history active session scan

```
Sort  (cost=413.43..415.00 rows=627 width=24) (actual time=1.331..1.360 rows=660 loops=1)
  Sort Key: ws.workout_date, ws.id
  Sort Method: quicksort  Memory: 55kB
  Buffers: shared hit=51
  ->  Hash Semi Join  (cost=262.73..384.30 rows=627 width=24) (actual time=0.944..1.239 rows=660 loops=1)
        Hash Cond: (ws.id = we.workout_session_id)
        Buffers: shared hit=51
        ->  Index Only Scan Backward using idx_ws_user_date_id_active on workout_sessions ws  (cost=0.28..110.57 rows=1045 width=24) (actual time=0.017..0.148 rows=1045 loops=1)
              Index Cond: (user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid)
              Heap Fetches: 0
              Buffers: shared hit=15
        ->  Hash  (cost=224.86..224.86 rows=3007 width=16) (actual time=0.906..0.907 rows=3007 loops=1)
              Buckets: 4096  Batches: 1  Memory Usage: 173kB
              Buffers: shared hit=36
              ->  Index Only Scan using idx_we_exercise_session on workout_exercises we  (cost=0.29..224.86 rows=3007 width=16) (actual time=0.013..0.469 rows=3007 loops=1)
                    Index Cond: (exercise_id = 'b284a0af-5183-4343-b145-4e53cb564773'::uuid)
                    Heap Fetches: 15
                    Buffers: shared hit=36
Planning:
  Buffers: shared hit=13
Planning Time: 0.431 ms
Execution Time: 1.526 ms
```

### Q7 — Anomaly baseline MAX(weight_kg) pushdown

```
GroupAggregate  (cost=126.54..1602.92 rows=1 width=48) (actual time=9.935..9.938 rows=1 loops=1)
  Buffers: shared hit=2331
  ->  Nested Loop  (cost=126.54..1596.64 rows=2508 width=20) (actual time=3.044..9.437 rows=2636 loops=1)
        Buffers: shared hit=2331
        ->  Hash Join  (cost=126.25..529.10 rows=627 width=64) (actual time=2.996..5.216 rows=659 loops=1)
              Hash Cond: (we.workout_session_id = s.id)
              Buffers: shared hit=222
              ->  Seq Scan on workout_exercises we  (cost=0.00..394.95 rows=3007 width=48) (actual time=0.007..1.578 rows=3007 loops=1)
                    Filter: (exercise_id = 'b284a0af-5183-4343-b145-4e53cb564773'::uuid)
                    Rows Removed by Filter: 12029
                    Buffers: shared hit=207
              ->  Hash  (cost=113.18..113.18 rows=1045 width=16) (actual time=2.974..2.975 rows=1044 loops=1)
                    Buckets: 2048  Batches: 1  Memory Usage: 65kB
                    Buffers: shared hit=15
                    ->  Index Only Scan using idx_ws_user_date_id_active on workout_sessions s  (cost=0.28..113.18 rows=1045 width=16) (actual time=0.057..0.259 rows=1044 loops=1)
                          Index Cond: (user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid)
                          Filter: (id <> 'bbbbbbbb-0001-4000-8000-00000000044b'::uuid)
                          Rows Removed by Filter: 1
                          Heap Fetches: 0
                          Buffers: shared hit=15
        ->  Index Scan using idx_wset_session on workout_sets ws  (cost=0.29..1.69 rows=1 width=36) (actual time=0.003..0.005 rows=4 loops=659)
              Index Cond: (workout_session_id = we.workout_session_id)
              Filter: (we.id = workout_exercise_id)
              Rows Removed by Filter: 8
              Buffers: shared hit=2109
Planning:
  Buffers: shared hit=66
Planning Time: 1.488 ms
Execution Time: 10.086 ms
```

Note: the Q7 top plan node reports `Buffers: shared hit=2331`. The Nested Loop child `Index Scan using idx_wset_session` reports `Buffers: shared hit=2109`. `2331` is the Q7 total; `2109` is the sets-index child.

### Q8 — Anomaly high-frequency COUNT(*) window on created_at

```
Aggregate  (cost=164.24..164.25 rows=1 width=4) (actual time=0.483..0.484 rows=1 loops=1)
  Buffers: shared hit=64
  ->  Seq Scan on workout_sessions  (cost=0.00..164.24 rows=1 width=0) (actual time=0.481..0.482 rows=0 loops=1)
        Filter: ((deleted_at IS NULL) AND (user_id = 'bbbbbbbb-0000-4000-8000-000000000001'::uuid) AND (created_at >= (now() - '01:00:00'::interval)))
        Rows Removed by Filter: 5012
        Buffers: shared hit=64
Planning:
  Buffers: shared hit=3
Planning Time: 0.163 ms
Execution Time: 0.499 ms
```

---

## 5. Index tuning and bottleneck analysis

### 5.1 `pg_trgm` GIN vs heavy-user index scans (Q1)

`idx_we_name_snapshot_trgm` exists and is valid for `ILIKE '%bench%'`. On this heavy-user page query the planner did **not** use it. It walked `idx_ws_user_date_id_active` in `(workout_date DESC, id DESC)` order, probed `uq_we_session_position` per session, and applied `exercise_name_snapshot ~~* '%bench%'` as a filter. Page 1 stopped after 33 sessions / 21 matches.

That choice is rational for a single-user `LIMIT 21` query: the partial user/date index already returns sessions in the required order, so PostgreSQL can stop early. A GIN bitmap would find every matching `workout_exercises` row in the table first, then join back to sessions and sort. GIN remains the right tool for catalog-wide or weakly selective name search, and for users whose matching sessions are sparse enough that the nested-loop probe would walk a large fraction of history. No GIN drop is recommended from this run.

Q1b used the same plan. The keyset predicate discarded the 33 first-page sessions (`Rows Removed by Filter: 33`) and still returned 21 rows in 0.353 ms.

### 5.2 Q8 `countRecentActiveSessions` and a future `(user_id, created_at)` index

`workout_sessions` currently has `idx_ws_user_date_id_active` on `(user_id, workout_date DESC, id DESC) WHERE deleted_at IS NULL`. Q8 filters `user_id`, `deleted_at IS NULL`, and `created_at >= NOW() - interval`. The planner chose a **sequential scan** of all 5012 benchmark sessions and removed 5012 rows. Seed `created_at` values are historical (`2026-01` through `2026-06`), so the 60-minute `NOW()` window matched 0 rows. The scan shape is the finding: without a `created_at` index, PostgreSQL cannot bound the high-frequency window.

Recommended future DDL, not applied in this prompt:

```sql
CREATE INDEX idx_ws_user_created_at_active
  ON workout_sessions (user_id, created_at DESC)
  WHERE deleted_at IS NULL;
```

Trade-off: every session insert and soft-delete updates one more partial index. Benefit: Q8 becomes an index range scan on `(user_id, created_at)` instead of a table scan. At 50K+ sessions per heavy user this matters more than the 0.499 ms measured here on 5K rows.

### 5.3 Q6 `findActiveSessionsForExercise`: JS aggregation vs SQL pushdown

Q6a (30-day window) returned 109 sessions in 0.406 ms. Q6b (full active history for bench press) returned 660 sessions in 1.526 ms. Both used `idx_ws_user_date_id_active` and `idx_we_exercise_session`.

The production path then loads every matching session with nested exercises and sets and aggregates period-best / rebuild candidates in JavaScript. At 660 sessions × ~4 sets that payload is still small. At the INDEX_STRATEGY target of ≥ 50,000 records **per user**, the same rebuild would pull tens of thousands of set rows into Node for a `MAX` / volume / Epley reduction that PostgreSQL can do in one grouped query.

Recommended future direction: keep the current JS calculator for correctness tests, and add a parameterized SQL aggregate for rebuild / period-best once a user crosses a measured session threshold. Do not change P03 migrations in this prompt.

### 5.4 Q3 `batchLoadChildren` extra `workout_sessions` join

P07 scopes child loads by `workoutSession.userId` and `deletedAt IS NULL`. Q3a/Q3b therefore join `workout_sessions` even though the parent page already selected those session IDs for the same user.

Measured cost on a 20-session page: 0.545 ms and 0.669 ms. The planner used `Index Only Scan` on `idx_ws_user_date_id_active` for the current user (1045 active sessions, 15 buffer hits) and hashed that set against the 20 requested IDs. The extra join is defense-in-depth against IDOR, not a latency problem at this page size. It would become more expensive if the hash side always loaded every active session for a 50K-session user. A future tightening could pass the already-authorized page IDs only, after the history query has already enforced `user_id` and `deleted_at IS NULL`. Keep the join until that authorization argument is explicit.

### 5.5 Q7 baseline pushdown

P10a correctly moved `MAX(weight_kg)` into SQL. On this dataset the query still took 10.086 ms and 2331 shared hits because the planner sequential-scanned `workout_exercises` (`Rows Removed by Filter: 12029`) instead of using `idx_we_exercise_session`, then nested-looped 659 sessions into `idx_wset_session`. The index exists and Q6 used it; Q7 did not. After the table grows, `ANALYZE` plus a rewrite that starts from `workout_sessions` for the user and then `idx_we_exercise_session` / `idx_wset_session` is the first tuning candidate. A covering sets index is not justified by this 60K-set run.

### 5.6 Other indexes that behaved as designed

- Q2 used `idx_ws_user_date_id_active`, then `uq_we_session_position` and `pk_exercise_muscle_groups`. `muscle_groups` is 11 rows, so the sequential scan is appropriate.
- Q4a/Q4b used `uq_pr_user_exercise_metric`. Snapshot reads are O(matching PR rows), not O(history).
- Q5 used `idx_prh_user_ex_metric_date`. The query does not constrain `metric_type`, so the planner used the `(user_id, exercise_id)` prefix and sorted 56 active history rows. Adding `metric_type` to the API filter would let the remaining index columns serve `ORDER BY achieved_at DESC, id DESC` without a sort.

### 5.7 P07 millisecond cursor vs microsecond `TIMESTAMPTZ`

History cursors encode `workoutDate.toISOString()`, which is millisecond precision. Q1b’s deep cursor compared against `2026-06-25 06:09:42.296+00`. The generator therefore stores millisecond-truncated timestamps. Direct SQL inserts that keep microseconds would make equality ties and `<` / `=` cursor branches disagree with API-written rows. Any future bulk loader must keep `date_trunc('milliseconds', ...)` or the same JS truncation.

---

## 6. Recommended future migrations (not applied)

1. `CREATE INDEX idx_ws_user_created_at_active ON workout_sessions (user_id, created_at DESC) WHERE deleted_at IS NULL;`
2. Revisit Q7 so the baseline `MAX(weight_kg)` query starts from the heavy user’s active sessions and uses `idx_we_exercise_session`.
3. Consider SQL aggregate pushdown for Q6 rebuild / period-best once per-user session counts approach the 50K design target.
4. Keep `idx_we_name_snapshot_trgm`; this heavy-user page query did not need it, but weakly selective name search still does.

P03 schema and migrations were left unchanged so these notes reflect the deployed indexes.

---

## 7. Concurrent soft-delete `40P01` deadlock and lock-order fix

The P11 concurrency suite reproduced a real PostgreSQL deadlock while two active sessions for the same `(user_id, exercise_id)` were soft-deleted at the same time (`DELETE` of the 100 kg session concurrent with `DELETE` of the 90 kg session). One request returned `200`; the other returned `500`. PostgreSQL 16 logged:

```
ERROR:  deadlock detected
DETAIL:  Process ... waits for ShareLock on transaction ...
Process ...: SELECT ... FROM personal_records ... ORDER BY exercise_id ASC, metric_type ASC FOR UPDATE
Process ...: UPDATE "public"."personal_records" SET ... "source_session_id" = $3 ...
CONTEXT:  while locking tuple ... in relation "personal_records"
```

### Root cause

The original soft-delete transaction locked in this order:

1. `SELECT ... FROM workout_sessions WHERE id = $sessionId FOR UPDATE`
2. `UPDATE workout_sessions SET deleted_at = ...`
3. `SELECT ... FROM personal_records ... ORDER BY exercise_id ASC, metric_type ASC FOR UPDATE`
4. Rebuild, which `UPDATE`s `personal_records.source_session_id` to a remaining session

`personal_records.source_session_id` has an `ON DELETE RESTRICT` foreign key to `workout_sessions`. Updating that FK takes a `FOR KEY SHARE` lock on the referenced remaining session.

Deadlock cycle with sessions 100 kg (`S100`) and 90 kg (`S90`):

- Transaction A (`DELETE S100`) holds `FOR UPDATE` on `S100` and `FOR UPDATE` on the PR rows, then needs `FOR KEY SHARE` on `S90` while rewriting `source_session_id`.
- Transaction B (`DELETE S90`) holds `FOR UPDATE` on `S90` and waits for the PR rows held by A.
- A waits on B’s session lock; B waits on A’s PR lock. PostgreSQL aborts one transaction with `40P01`.

`FOR UPDATE` on `workout_sessions` is stronger than needed: soft delete never changes the primary key `id`. `FOR UPDATE` conflicts with the FK `FOR KEY SHARE` lock; `FOR NO KEY UPDATE` does not.

### Fix applied

Soft delete now uses this lock order:

1. Read session metadata (`id`, `user_id`, `deleted_at`) and the session’s sorted `exerciseIds`. Fail fast with `404` if the session is missing or already deleted.
2. Lock `personal_records` rows for that user and those exercises in deterministic `(exercise_id ASC, metric_type ASC)` order.
3. Lock the target `workout_sessions` row with `FOR NO KEY UPDATE`.
4. Re-check `(!lockedSession || lockedSession.deletedAt)` after the session lock so two concurrent `DELETE`s of the **same** session still serialize to `[200, 404]`.
5. Soft-delete and rebuild while the PR locks are already held.

Concurrent deletes of two different sessions for the same exercise now queue on the PR rows first. The winner can rewrite `source_session_id` without waiting on a `FOR UPDATE` held by the other delete. `FOR NO KEY UPDATE` also lets the FK `FOR KEY SHARE` proceed if the other session is already locked for a non-key update.

This is an application lock-order change only. No P03 index or constraint was altered.
