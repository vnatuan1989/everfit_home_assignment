import {
  BadRequestException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import {
  InvalidUtcDateError,
  parseIso8601Utc,
} from '../../common/utils/utc-date.util';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CatalogExercise } from '../exercise-catalog/exercise-catalog.types';
import { ExerciseCatalogService } from '../exercise-catalog/exercise-catalog.service';
import { UnitConversionService } from '../unit-conversion/unit-conversion.service';
import { CreateWorkoutDto } from './create-workout.dto';
import { CreateWorkoutExerciseDto } from './create-workout-exercise.dto';
import { CreateWorkoutSetDto } from './create-workout-set.dto';
import { DEFAULT_SOURCE_TYPE } from './workout-logging.constants';
import { toWorkoutSessionResponse } from './workout-logging.mapper';
import {
  LoggedWorkoutSession,
  ResolvedWorkoutExercise,
} from './workout-logging.types';

const SESSION_INCLUDE = {
  workoutExercises: {
    include: {
      exercise: true,
      workoutSets: true,
    },
  },
} satisfies Prisma.WorkoutSessionInclude;

@Injectable()
export class WorkoutLoggingService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly exerciseCatalogService: ExerciseCatalogService,
    private readonly unitConversionService: UnitConversionService,
    private readonly appConfigService: AppConfigService,
  ) {}

  async logWorkoutSession(
    input: CreateWorkoutDto,
  ): Promise<LoggedWorkoutSession> {
    this.assertSessionBounds(input);
    const workoutDate = this.parseWorkoutDate(input.workoutDate);
    const resolvedExercises = await this.resolveExercises(input.exercises);

    const createdSession = await this.prismaService.$transaction(async (tx) => {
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

      return tx.workoutSession.findUniqueOrThrow({
        where: { id: session.id },
        include: SESSION_INCLUDE,
      });
    });

    return toWorkoutSessionResponse(createdSession);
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
          throw new UnprocessableEntityException(
            'Referenced exercise is not in the active controlled catalog',
          );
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
      .map((exercise) => exercise.exerciseId)
      .filter((exerciseId): exerciseId is string => Boolean(exerciseId));
    const catalogById = new Map(
      (await this.exerciseCatalogService.findActiveByIds(requestedIds)).map(
        (exercise) => [exercise.id, exercise],
      ),
    );

    const resolved = new Map<number, CatalogExercise>();

    for (const [index, exercise] of exercises.entries()) {
      const catalogExercise = await this.resolveCatalogExercise(
        exercise,
        catalogById,
      );
      if (!catalogExercise) {
        throw new UnprocessableEntityException(
          'Referenced exercise is not in the active controlled catalog',
        );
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
      matches.push(catalogById.get(exercise.exerciseId) ?? null);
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
      this.unitConversionService.toKg(0, normalizedUnit);
      return normalizedUnit;
    } catch (error: unknown) {
      if (error instanceof BadRequestException) {
        throw error;
      }

      throw new BadRequestException('Unsupported weight unit');
    }
  }

  private assertWeightSemantics(
    catalogExercise: CatalogExercise,
    weightKg: Decimal,
    exerciseIndex: number,
    setNumber: number,
  ): void {
    if (catalogExercise.exerciseType === 'WEIGHTED' && weightKg.lte(0)) {
      throw new UnprocessableEntityException(
        `Weighted exercise '${catalogExercise.name}' requires weight > 0 at exercises[${exerciseIndex}].sets setNumber ${setNumber}`,
      );
    }

    if (catalogExercise.exerciseType === 'BODYWEIGHT' && !weightKg.eq(0)) {
      throw new UnprocessableEntityException(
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
