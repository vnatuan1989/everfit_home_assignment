import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { UnitConversionService } from '../unit-conversion/unit-conversion.service';
import {
  assertValidHistoryDateRange,
  parseHistoryFromDate,
  parseHistoryToDate,
} from './history-date-range.util';
import { toContainsLikePattern } from './like-pattern.util';
import {
  DEFAULT_DISPLAY_UNIT,
  EMPTY_HISTORY_MESSAGE,
  UUID_PATTERN,
} from './workout-history.constants';
import {
  decodeWorkoutHistoryCursor,
  encodeWorkoutHistoryCursor,
} from './workout-history-cursor.util';
import { WorkoutHistoryQueryDto } from './workout-history-query.dto';
import { throwUnsupportedUnit } from './workout-history.errors';
import { assembleWorkoutHistorySessions } from './workout-history.mapper';
import {
  DecodedWorkoutHistoryCursor,
  ParsedHistoryDateBound,
  WorkoutHistoryResponse,
  WorkoutHistorySessionRow,
} from './workout-history.types';

type SessionQueryInput = {
  userId: string;
  exerciseName: string | undefined;
  muscleGroup: string | undefined;
  fromDate: ParsedHistoryDateBound | undefined;
  toDate: ParsedHistoryDateBound | undefined;
  cursor: DecodedWorkoutHistoryCursor | undefined;
  fetchLimit: number;
};

@Injectable()
export class WorkoutHistoryService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly unitConversionService: UnitConversionService,
    private readonly appConfigService: AppConfigService,
  ) {}

  async findHistory(
    userId: string,
    query: WorkoutHistoryQueryDto,
  ): Promise<WorkoutHistoryResponse> {
    const limit = this.resolveLimit(query.limit);
    const displayUnit = this.resolveDisplayUnit(query.unit);
    const exerciseName = this.normalizeOptionalFilter(query.exerciseName);
    const muscleGroup = this.normalizeOptionalFilter(query.muscleGroup);
    const fromDate = query.fromDate
      ? parseHistoryFromDate(query.fromDate)
      : undefined;
    const toDate = query.toDate ? parseHistoryToDate(query.toDate) : undefined;
    assertValidHistoryDateRange(fromDate, toDate);

    const cursor = query.cursor
      ? decodeWorkoutHistoryCursor(query.cursor)
      : undefined;

    const sessionRows = await this.querySessions({
      userId,
      exerciseName,
      muscleGroup,
      fromDate,
      toDate,
      cursor,
      fetchLimit: limit + 1,
    });

    const hasMore = sessionRows.length > limit;
    const pageSessions = hasMore ? sessionRows.slice(0, limit) : sessionRows;
    const lastSession = pageSessions[pageSessions.length - 1];
    const nextCursor =
      hasMore && lastSession
        ? encodeWorkoutHistoryCursor(lastSession.workoutDate, lastSession.id)
        : null;

    const pageSessionIds = pageSessions.map((session) => session.id);
    const [exercises, sets] = await this.batchLoadChildren(
      userId,
      pageSessionIds,
    );

    const data = assembleWorkoutHistorySessions({
      sessions: pageSessions,
      exercises,
      sets,
      displayUnit,
      unitConversionService: this.unitConversionService,
    });

    return {
      data,
      pagination: {
        limit,
        hasMore,
        nextCursor,
      },
      message: data.length === 0 ? EMPTY_HISTORY_MESSAGE : null,
    };
  }

  private resolveLimit(limit: number | undefined): number {
    const resolvedLimit = limit ?? this.appConfigService.defaultPageLimit;
    return Math.min(resolvedLimit, this.appConfigService.maxPageLimit);
  }

  private resolveDisplayUnit(unit: string | undefined): string {
    const requestedUnit = unit && unit.length > 0 ? unit : DEFAULT_DISPLAY_UNIT;

    let normalizedUnit: string;
    try {
      normalizedUnit = this.unitConversionService.normalizeUnit(requestedUnit);
    } catch (error: unknown) {
      if (error instanceof BadRequestException) {
        throwUnsupportedUnit(
          `Unsupported unit. Supported units: ${this.unitConversionService.getSupportedUnits().join(', ')}`,
        );
      }

      throw error;
    }

    if (
      !this.unitConversionService.getSupportedUnits().includes(normalizedUnit)
    ) {
      throwUnsupportedUnit(
        `Unsupported unit '${normalizedUnit}'. Supported units: ${this.unitConversionService.getSupportedUnits().join(', ')}`,
      );
    }

    return normalizedUnit;
  }

  private normalizeOptionalFilter(
    value: string | undefined,
  ): string | undefined {
    if (value === undefined) {
      return undefined;
    }

    const trimmed = value.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  }

  private async querySessions(
    input: SessionQueryInput,
  ): Promise<WorkoutHistorySessionRow[]> {
    const conditions: Prisma.Sql[] = [
      Prisma.sql`ws.user_id = ${input.userId}::uuid`,
      Prisma.sql`ws.deleted_at IS NULL`,
    ];

    if (input.fromDate) {
      conditions.push(
        Prisma.sql`ws.workout_date >= ${input.fromDate.queryInstant}`,
      );
    }

    if (input.toDate) {
      if (input.toDate.isDateOnly) {
        conditions.push(
          Prisma.sql`ws.workout_date < ${input.toDate.queryInstant}`,
        );
      } else {
        conditions.push(
          Prisma.sql`ws.workout_date <= ${input.toDate.queryInstant}`,
        );
      }
    }

    if (input.cursor) {
      conditions.push(
        Prisma.sql`(
          ws.workout_date < ${input.cursor.workoutDate}
          OR (
            ws.workout_date = ${input.cursor.workoutDate}
            AND ws.id < ${input.cursor.id}::uuid
          )
        )`,
      );
    }

    if (input.exerciseName) {
      const likePattern = toContainsLikePattern(input.exerciseName);
      conditions.push(
        Prisma.sql`EXISTS (
          SELECT 1
          FROM workout_exercises we
          WHERE we.workout_session_id = ws.id
            AND we.exercise_name_snapshot ILIKE ${likePattern} ESCAPE '\\'
        )`,
      );
    }

    if (input.muscleGroup) {
      conditions.push(this.buildMuscleGroupCondition(input.muscleGroup));
    }

    const whereSql = Prisma.join(conditions, ' AND ');
    const rows = await this.prismaService.$queryRaw<WorkoutHistorySessionRow[]>`
      SELECT
        ws.id AS id,
        ws.workout_date AS "workoutDate",
        ws.source_type AS "sourceType"
      FROM workout_sessions ws
      WHERE ${whereSql}
      ORDER BY ws.workout_date DESC, ws.id DESC
      LIMIT ${input.fetchLimit}
    `;

    return rows.map((row) => ({
      id: row.id,
      workoutDate:
        row.workoutDate instanceof Date
          ? row.workoutDate
          : new Date(row.workoutDate),
      sourceType: row.sourceType,
    }));
  }

  private buildMuscleGroupCondition(muscleGroup: string): Prisma.Sql {
    if (UUID_PATTERN.test(muscleGroup)) {
      return Prisma.sql`EXISTS (
        SELECT 1
        FROM workout_exercises we
        INNER JOIN exercise_muscle_groups emg
          ON emg.exercise_id = we.exercise_id
        INNER JOIN muscle_groups mg
          ON mg.id = emg.muscle_group_id
        WHERE we.workout_session_id = ws.id
          AND mg.is_active = TRUE
          AND mg.id = ${muscleGroup}::uuid
      )`;
    }

    return Prisma.sql`EXISTS (
      SELECT 1
      FROM workout_exercises we
      INNER JOIN exercise_muscle_groups emg
        ON emg.exercise_id = we.exercise_id
      INNER JOIN muscle_groups mg
        ON mg.id = emg.muscle_group_id
      WHERE we.workout_session_id = ws.id
        AND mg.is_active = TRUE
        AND LOWER(mg.code) = LOWER(${muscleGroup})
    )`;
  }

  private async batchLoadChildren(
    userId: string,
    sessionIds: string[],
  ): Promise<
    [
      Array<{
        id: string;
        workoutSessionId: string;
        exerciseId: string;
        exerciseNameSnapshot: string;
        exerciseTypeSnapshot: string;
        position: number;
      }>,
      Array<{
        workoutExerciseId: string;
        workoutSessionId: string;
        setNumber: number;
        reps: number;
        originalWeight: Prisma.Decimal;
        originalUnit: string;
        weightKg: Prisma.Decimal;
      }>,
    ]
  > {
    if (sessionIds.length === 0) {
      return [[], []];
    }

    const [exercises, sets] = await Promise.all([
      this.prismaService.workoutExercise.findMany({
        where: {
          workoutSessionId: { in: sessionIds },
          workoutSession: {
            userId,
            deletedAt: null,
          },
        },
        select: {
          id: true,
          workoutSessionId: true,
          exerciseId: true,
          exerciseNameSnapshot: true,
          exerciseTypeSnapshot: true,
          position: true,
        },
        orderBy: [{ workoutSessionId: 'asc' }, { position: 'asc' }],
      }),
      this.prismaService.workoutSet.findMany({
        where: {
          workoutSessionId: { in: sessionIds },
          workoutSession: {
            userId,
            deletedAt: null,
          },
        },
        select: {
          workoutExerciseId: true,
          workoutSessionId: true,
          setNumber: true,
          reps: true,
          originalWeight: true,
          originalUnit: true,
          weightKg: true,
        },
        orderBy: [{ workoutExerciseId: 'asc' }, { setNumber: 'asc' }],
      }),
    ]);

    return [exercises, sets];
  }
}
