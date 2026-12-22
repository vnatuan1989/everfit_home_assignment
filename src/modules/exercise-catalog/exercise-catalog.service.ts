import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import {
  CatalogExercise,
  CatalogMuscleGroup,
  ExerciseType,
  MuscleRole,
  SearchActiveExercisesInput,
} from './exercise-catalog.types';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const EXERCISE_INCLUDE = {
  exerciseMuscleGroups: {
    include: {
      muscleGroup: true,
    },
    orderBy: {
      role: 'asc' as const,
    },
  },
} satisfies Prisma.ExerciseInclude;

type ExerciseWithMuscleGroups = Prisma.ExerciseGetPayload<{
  include: typeof EXERCISE_INCLUDE;
}>;

@Injectable()
export class ExerciseCatalogService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly appConfigService: AppConfigService,
  ) {}

  async findActiveByIds(ids: string[]): Promise<CatalogExercise[]> {
    const uniqueIds = [...new Set(ids.filter((id) => id.length > 0))];
    if (uniqueIds.length === 0) {
      return [];
    }

    const exercises = await this.prismaService.exercise.findMany({
      where: {
        id: { in: uniqueIds },
        isActive: true,
      },
      include: EXERCISE_INCLUDE,
      orderBy: { name: 'asc' },
      take: this.appConfigService.maxPageLimit,
    });

    return exercises.map((exercise) => this.toCatalogExercise(exercise));
  }

  async findActiveByCode(code: string): Promise<CatalogExercise | null> {
    const normalizedCode = code.trim().toUpperCase();
    if (normalizedCode.length === 0) {
      return null;
    }

    const exercise = await this.prismaService.exercise.findFirst({
      where: {
        code: normalizedCode,
        isActive: true,
      },
      include: EXERCISE_INCLUDE,
    });

    return exercise ? this.toCatalogExercise(exercise) : null;
  }

  async findActiveByName(name: string): Promise<CatalogExercise | null> {
    const normalizedName = name.trim();
    if (normalizedName.length === 0) {
      return null;
    }

    const exercise = await this.prismaService.exercise.findFirst({
      where: {
        name: { equals: normalizedName, mode: 'insensitive' },
        isActive: true,
      },
      include: EXERCISE_INCLUDE,
    });

    return exercise ? this.toCatalogExercise(exercise) : null;
  }

  async searchActive(
    input: SearchActiveExercisesInput = {},
  ): Promise<CatalogExercise[]> {
    const exercises = await this.prismaService.exercise.findMany({
      where: this.buildSearchWhere(input),
      include: EXERCISE_INCLUDE,
      orderBy: { name: 'asc' },
      take: this.appConfigService.maxPageLimit,
    });

    return exercises.map((exercise) => this.toCatalogExercise(exercise));
  }

  async listActiveMuscleGroups(): Promise<CatalogMuscleGroup[]> {
    const muscleGroups = await this.prismaService.muscleGroup.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      take: this.appConfigService.maxPageLimit,
    });

    return muscleGroups.map((muscleGroup) => ({
      id: muscleGroup.id,
      code: muscleGroup.code,
      name: muscleGroup.name,
      isActive: muscleGroup.isActive,
    }));
  }

  private buildSearchWhere(
    input: SearchActiveExercisesInput,
  ): Prisma.ExerciseWhereInput {
    const where: Prisma.ExerciseWhereInput = {
      isActive: true,
    };

    const search = input.search?.trim();
    if (search) {
      where.name = {
        contains: search,
        mode: 'insensitive',
      };
    }

    if (input.exerciseType) {
      where.exerciseType = input.exerciseType;
    }

    const muscleGroup = input.muscleGroup?.trim();
    if (muscleGroup) {
      where.exerciseMuscleGroups = {
        some: {
          muscleGroup: UUID_PATTERN.test(muscleGroup)
            ? { id: muscleGroup, isActive: true }
            : { code: muscleGroup.toUpperCase(), isActive: true },
        },
      };
    }

    return where;
  }

  private toCatalogExercise(
    exercise: ExerciseWithMuscleGroups,
  ): CatalogExercise {
    return {
      id: exercise.id,
      code: exercise.code,
      name: exercise.name,
      exerciseType: this.toExerciseType(exercise.exerciseType),
      isActive: exercise.isActive,
      muscleGroups: exercise.exerciseMuscleGroups.map((mapping) => ({
        code: mapping.muscleGroup.code,
        name: mapping.muscleGroup.name,
        role: this.toMuscleRole(mapping.role),
      })),
    };
  }

  private toExerciseType(value: string): ExerciseType {
    return value === 'BODYWEIGHT' ? 'BODYWEIGHT' : 'WEIGHTED';
  }

  private toMuscleRole(value: string): MuscleRole {
    return value === 'SECONDARY' ? 'SECONDARY' : 'PRIMARY';
  }
}
