import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import {
  InvalidUtcDateError,
  parseIso8601Utc,
} from '../../common/utils/utc-date.util';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AnomalyDetectionService } from '../anomaly-detection/anomaly-detection.service';
import {
  CatalogExercise,
  ExerciseType,
} from '../exercise-catalog/exercise-catalog.types';
import { ExerciseCatalogService } from '../exercise-catalog/exercise-catalog.service';
import { PersonalRecordsService } from '../personal-records/personal-records.service';
import { UnitConversionService } from '../unit-conversion/unit-conversion.service';
import {
  hashCanonicalWorkoutRequest,
  hashesEqual,
} from './canonical-request-hash';
import { CreateWorkoutDto } from './create-workout.dto';
import { DeleteWorkoutDto } from './delete-workout.dto';
import { CreateWorkoutExerciseDto } from './create-workout-exercise.dto';
import { CreateWorkoutSetDto } from './create-workout-set.dto';
import { normalizeIdempotencyKey } from './idempotency-key.util';
import { DEFAULT_SOURCE_TYPE } from './workout-logging.constants';
import {
  throwExerciseNotFoundOrInactive,
  throwIdempotencyKeyInProgress,
  throwIdempotencyPayloadMismatch,
  throwInvalidExerciseWeight,
  throwUnsupportedUnit,
  throwWorkoutSessionNotFound,
} from './workout-logging.errors';
import { toWorkoutSessionResponse } from './workout-logging.mapper';
import {
  LoggedWorkoutSession,
  ResolvedWorkoutExercise,
  WorkoutWriteResult,
} from './workout-logging.types';
import { SoftDeleteWorkoutResponse } from '../personal-records/personal-records.types';

const SESSION_INCLUDE = {
  workoutExercises: {
    include: {
      exercise: true,
      workoutSets: true,
    },
  },
} satisfies Prisma.WorkoutSessionInclude;

type TransactionClient = Prisma.TransactionClient;

@Injectable()
export class WorkoutLoggingService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly exerciseCatalogService: ExerciseCatalogService,
    private readonly unitConversionService: UnitConversionService,
    private readonly appConfigService: AppConfigService,
    private readonly personalRecordsService: PersonalRecordsService,
    private readonly anomalyDetectionService: AnomalyDetectionService,
  ) {}

  async softDeleteWorkoutSession(
    sessionId: string,
    input: DeleteWorkoutDto = {},
  ): Promise<SoftDeleteWorkoutResponse> {
    return this.prismaService.$transaction(async (tx) => {
      const requestedSessionId = sessionId.toLowerCase();
      const session =
        await this.personalRecordsService.findSessionForSoftDelete(
          tx,
          requestedSessionId,
        );

      if (!session || session.deletedAt) {
        throwWorkoutSessionNotFound();
      }

      const normalizedSessionId = session.id.toLowerCase();
      const exerciseIds = [
        ...(await this.personalRecordsService.findSessionExerciseIds(
          tx,
          normalizedSessionId,
        )),
      ].sort();

      await this.personalRecordsService.lockPersonalRecordsForSoftDelete(
        tx,
        session.userId,
        exerciseIds,
      );

      const lockedSession =
        await this.personalRecordsService.lockSessionForSoftDelete(
          tx,
          normalizedSessionId,
        );

      if (!lockedSession || lockedSession.deletedAt) {
        throwWorkoutSessionNotFound();
      }

      const deletedAt = new Date();

      await this.personalRecordsService.softDeleteSession(tx, {
        sessionId: normalizedSessionId,
        deletedAt,
        deletedBy: input.deletedBy ?? null,
        deletionReason: input.deletionReason ?? null,
      });

      const recomputedPersonalRecords =
        await this.personalRecordsService.rebuildPrsAfterSessionDelete(tx, {
          userId: lockedSession.userId,
          sessionId: normalizedSessionId,
          exerciseIds,
          invalidatedAt: deletedAt,
        });

      return {
        id: normalizedSessionId,
        deletedAt: deletedAt.toISOString(),
        recomputedPersonalRecords,
      };
    });
  }

  async logWorkoutSession(
    input: CreateWorkoutDto,
    rawIdempotencyKey?: string,
  ): Promise<WorkoutWriteResult> {
    this.assertSessionBounds(input);
    const workoutDate = this.parseWorkoutDate(input.workoutDate);
    const resolvedExercises = await this.resolveExercises(input.exercises);
    const idempotencyKey = normalizeIdempotencyKey(rawIdempotencyKey);

    if (!idempotencyKey) {
      const responseBody = await this.prismaService.$transaction((tx) =>
        this.persistWorkoutSession(tx, input, workoutDate, resolvedExercises),
      );

      return {
        statusCode: 201,
        body: responseBody,
        isReplay: false,
      };
    }

    const requestHash = hashCanonicalWorkoutRequest(input);

    return this.prismaService.$transaction(async (tx) => {
      const insertedRows = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO idempotency_keys (
          id,
          user_id,
          idempotency_key,
          request_hash,
          status,
          resource_id,
          response_status,
          response_body,
          created_at,
          expires_at
        )
        VALUES (
          gen_random_uuid(),
          ${input.userId}::uuid,
          ${idempotencyKey},
          ${requestHash},
          'PROCESSING',
          NULL,
          NULL,
          NULL,
          NOW(),
          NOW() + INTERVAL '24 hours'
        )
        ON CONFLICT (user_id, idempotency_key) DO NOTHING
        RETURNING id
      `;

      const insertedId = insertedRows[0]?.id;
      if (insertedId) {
        const responseBody = await this.persistWorkoutSession(
          tx,
          input,
          workoutDate,
          resolvedExercises,
        );

        await tx.idempotencyKey.update({
          where: { id: insertedId },
          data: {
            status: 'COMPLETED',
            resourceId: responseBody.id,
            responseStatus: 201,
            responseBody: JSON.parse(
              JSON.stringify(responseBody),
            ) as Prisma.InputJsonValue,
          },
        });

        return {
          statusCode: 201,
          body: responseBody,
          isReplay: false,
        };
      }

      return this.replayOrRejectIdempotentRequest(
        tx,
        input.userId,
        idempotencyKey,
        requestHash,
      );
    });
  }

  private async persistWorkoutSession(
    tx: TransactionClient,
    input: CreateWorkoutDto,
    workoutDate: Date,
    resolvedExercises: ResolvedWorkoutExercise[],
  ): Promise<LoggedWorkoutSession> {
    const session = await tx.workoutSession.create({
      data: {
        userId: input.userId,
        workoutDate,
        sourceType: input.sourceType ?? DEFAULT_SOURCE_TYPE,
      },
    });

    for (const exercise of resolvedExercises) {
      const workoutExercise = await tx.workoutExercise.create({
        data: {
          workoutSessionId: session.id,
          exerciseId: exercise.exerciseId,
          exerciseNameSnapshot: exercise.exerciseName,
          exerciseTypeSnapshot: exercise.exerciseType,
          position: exercise.position,
        },
      });

      await tx.workoutSet.createMany({
        data: exercise.sets.map((set) => ({
          workoutExerciseId: workoutExercise.id,
          workoutSessionId: session.id,
          setNumber: set.setNumber,
          reps: set.reps,
          originalWeight: set.originalWeight,
          originalUnit: set.originalUnit,
          weightKg: set.weightKg,
        })),
      });
    }

    const createdSession = await tx.workoutSession.findUniqueOrThrow({
      where: { id: session.id },
      include: SESSION_INCLUDE,
    });
    const newPersonalRecords =
      await this.personalRecordsService.evaluateAndPersistSessionPrs(tx, {
        userId: input.userId,
        sessionId: createdSession.id,
        workoutDate: createdSession.workoutDate,
        exercises: createdSession.workoutExercises.map((exercise) => ({
          exerciseId: exercise.exerciseId,
          exerciseType: toExerciseTypeSnapshot(exercise.exerciseTypeSnapshot),
          sets: exercise.workoutSets.map((set) => ({
            setId: set.id,
            reps: set.reps,
            weightKg: set.weightKg.toFixed(4),
          })),
        })),
      });

    const anomaliesFlagged =
      await this.anomalyDetectionService.evaluateAndPersistSessionAnomalies(
        tx,
        {
          userId: input.userId,
          sessionId: createdSession.id,
          exercises: createdSession.workoutExercises.map((exercise) => ({
            exerciseId: exercise.exerciseId,
            sets: exercise.workoutSets.map((set) => ({
              reps: set.reps,
              weightKg: set.weightKg.toFixed(4),
            })),
          })),
        },
      );

    return toWorkoutSessionResponse(
      createdSession,
      newPersonalRecords,
      anomaliesFlagged,
    );
  }

  private async replayOrRejectIdempotentRequest(
    tx: TransactionClient,
    userId: string,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<WorkoutWriteResult> {
    const existingKey = await tx.idempotencyKey.findUnique({
      where: {
        userId_idempotencyKey: {
          userId,
          idempotencyKey,
        },
      },
    });

    if (!existingKey) {
      throw new Error('Idempotency key conflict row was not found');
    }

    if (!hashesEqual(existingKey.requestHash, requestHash)) {
      throwIdempotencyPayloadMismatch();
    }

    if (existingKey.status === 'PROCESSING') {
      throwIdempotencyKeyInProgress();
    }

    // Expired keys still replay the original 201 body. Cleanup of expires_at
    // is out of scope; creating a second session would violate idempotency.
    // Soft-deleted resource sessions also replay the original creation response.
    if (
      existingKey.status === 'COMPLETED' &&
      existingKey.responseBody !== null &&
      existingKey.responseStatus !== null
    ) {
      return {
        statusCode: existingKey.responseStatus,
        body: existingKey.responseBody as unknown as LoggedWorkoutSession,
        isReplay: true,
      };
    }

    throw new Error('Completed idempotency key is missing a stored response');
  }

  private assertSessionBounds(input: CreateWorkoutDto): void {
    if (input.exercises.length > this.appConfigService.maxExercisesPerSession) {
      throw new BadRequestException(
        `exercises must contain at most ${this.appConfigService.maxExercisesPerSession} items`,
      );
    }

    for (const [exerciseIndex, exercise] of input.exercises.entries()) {
      if (exercise.sets.length > this.appConfigService.maxSetsPerExercise) {
        throw new BadRequestException(
          `exercises[${exerciseIndex}].sets must contain at most ${this.appConfigService.maxSetsPerExercise} items`,
        );
      }
    }
  }

  private parseWorkoutDate(workoutDate: string): Date {
    try {
      return parseIso8601Utc(workoutDate);
    } catch (error: unknown) {
      if (error instanceof InvalidUtcDateError) {
        throw new BadRequestException(error.message);
      }

      throw error;
    }
  }

  private async resolveExercises(
    exercises: CreateWorkoutExerciseDto[],
  ): Promise<ResolvedWorkoutExercise[]> {
    const assignedExercises = exercises.map((exercise, index) => ({
      ...exercise,
      position: exercise.position ?? index + 1,
      sets: exercise.sets.map((set, setIndex) => ({
        ...set,
        setNumber: set.setNumber ?? setIndex + 1,
      })),
    }));

    this.assertUniquePositions(assignedExercises);
    for (const [exerciseIndex, exercise] of assignedExercises.entries()) {
      this.assertExerciseIdentifier(exercise, exerciseIndex);
      this.assertUniqueSetNumbers(exercise.sets, exerciseIndex);
    }

    const catalogByRequestIndex = await this.lookupCatalog(assignedExercises);

    return assignedExercises
      .map((exercise, index) => {
        const catalogExercise = catalogByRequestIndex.get(index);
        if (!catalogExercise) {
          throwExerciseNotFoundOrInactive();
        }

        return {
          exerciseId: catalogExercise.id,
          exerciseCode: catalogExercise.code,
          exerciseName: catalogExercise.name,
          exerciseType: catalogExercise.exerciseType,
          position: exercise.position,
          sets: exercise.sets.map((set) =>
            this.resolveSet(set, catalogExercise, index),
          ),
        };
      })
      .sort((left, right) => left.position - right.position);
  }

  private async lookupCatalog(
    exercises: Array<CreateWorkoutExerciseDto & { position: number }>,
  ): Promise<Map<number, CatalogExercise>> {
    const requestedIds = exercises
      .map((exercise) => exercise.exerciseId?.toLowerCase())
      .filter((exerciseId): exerciseId is string => Boolean(exerciseId));
    const catalogById = new Map(
      (await this.exerciseCatalogService.findActiveByIds(requestedIds)).map(
        (exercise) => [exercise.id.toLowerCase(), exercise],
      ),
    );

    const resolved = new Map<number, CatalogExercise>();

    for (const [index, exercise] of exercises.entries()) {
      const catalogExercise = await this.resolveCatalogExercise(
        exercise,
        catalogById,
      );
      if (!catalogExercise) {
        throwExerciseNotFoundOrInactive();
      }

      resolved.set(index, catalogExercise);
    }

    return resolved;
  }

  private async resolveCatalogExercise(
    exercise: CreateWorkoutExerciseDto,
    catalogById: Map<string, CatalogExercise>,
  ): Promise<CatalogExercise | null> {
    const matches: Array<CatalogExercise | null> = [];

    if (exercise.exerciseId) {
      matches.push(catalogById.get(exercise.exerciseId.toLowerCase()) ?? null);
    }

    if (exercise.exerciseCode) {
      matches.push(
        await this.exerciseCatalogService.findActiveByCode(
          exercise.exerciseCode,
        ),
      );
    }

    if (exercise.exerciseName) {
      matches.push(
        await this.exerciseCatalogService.findActiveByName(
          exercise.exerciseName,
        ),
      );
    }

    if (matches.some((match) => match === null)) {
      return null;
    }

    const resolvedMatches = matches.filter(
      (match): match is CatalogExercise => match !== null,
    );
    const firstMatch = resolvedMatches[0];
    if (!firstMatch) {
      return null;
    }

    const hasConflict = resolvedMatches.some(
      (match) => match.id !== firstMatch.id,
    );
    return hasConflict ? null : firstMatch;
  }

  private resolveSet(
    set: CreateWorkoutSetDto & { setNumber: number },
    catalogExercise: CatalogExercise,
    exerciseIndex: number,
  ): ResolvedWorkoutExercise['sets'][number] {
    const normalizedUnit = this.normalizeSupportedUnit(set.unit);
    const originalWeight = new Decimal(set.weight.toString());
    const weightKg = this.unitConversionService.toKg(
      originalWeight.toFixed(4),
      normalizedUnit,
    );

    this.assertWeightSemantics(
      catalogExercise,
      weightKg,
      exerciseIndex,
      set.setNumber,
    );

    return {
      setNumber: set.setNumber,
      reps: set.reps,
      originalWeight: originalWeight.toFixed(4),
      originalUnit: normalizedUnit,
      weightKg: weightKg.toFixed(4),
    };
  }

  private normalizeSupportedUnit(unit: string): string {
    try {
      const normalizedUnit = this.unitConversionService.normalizeUnit(unit);
      if (
        !this.unitConversionService.getSupportedUnits().includes(normalizedUnit)
      ) {
        throwUnsupportedUnit(
          `Unsupported unit '${normalizedUnit}'. Supported units: ${this.unitConversionService.getSupportedUnits().join(', ')}`,
        );
      }

      return normalizedUnit;
    } catch (error: unknown) {
      if (error instanceof BadRequestException) {
        const response = error.getResponse();
        if (
          typeof response === 'object' &&
          response !== null &&
          'code' in response
        ) {
          throw error;
        }

        throwUnsupportedUnit(
          typeof response === 'string' ? response : 'Unsupported weight unit',
        );
      }

      throwUnsupportedUnit('Unsupported weight unit');
    }
  }

  private assertWeightSemantics(
    catalogExercise: CatalogExercise,
    weightKg: Decimal,
    exerciseIndex: number,
    setNumber: number,
  ): void {
    if (catalogExercise.exerciseType === 'WEIGHTED' && weightKg.lte(0)) {
      throwInvalidExerciseWeight(
        `Weighted exercise '${catalogExercise.name}' requires weight > 0 at exercises[${exerciseIndex}].sets setNumber ${setNumber}`,
      );
    }

    if (catalogExercise.exerciseType === 'BODYWEIGHT' && !weightKg.eq(0)) {
      throwInvalidExerciseWeight(
        `Bodyweight exercise '${catalogExercise.name}' requires weight = 0 at exercises[${exerciseIndex}].sets setNumber ${setNumber}`,
      );
    }
  }

  private assertExerciseIdentifier(
    exercise: CreateWorkoutExerciseDto,
    exerciseIndex: number,
  ): void {
    if (
      !exercise.exerciseId &&
      !exercise.exerciseCode &&
      !exercise.exerciseName
    ) {
      throw new BadRequestException(
        `exercises[${exerciseIndex}] must specify exerciseId, exerciseCode, or exerciseName`,
      );
    }
  }

  private assertUniquePositions(exercises: Array<{ position: number }>): void {
    const positions = exercises.map((exercise) => exercise.position);
    if (new Set(positions).size !== positions.length) {
      throw new BadRequestException(
        'exercises position values must be unique within the session',
      );
    }
  }

  private assertUniqueSetNumbers(
    sets: Array<{ setNumber: number }>,
    exerciseIndex: number,
  ): void {
    const setNumbers = sets.map((set) => set.setNumber);
    if (new Set(setNumbers).size !== setNumbers.length) {
      throw new BadRequestException(
        `exercises[${exerciseIndex}].sets setNumber values must be unique`,
      );
    }
  }
}

function toExerciseTypeSnapshot(value: string): ExerciseType {
  if (value === 'WEIGHTED' || value === 'BODYWEIGHT') {
    return value;
  }

  throw new Error(`Unsupported exercise type snapshot '${value}'`);
}
