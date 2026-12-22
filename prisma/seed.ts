import { PrismaClient } from '@prisma/client';
import { SEED_EXERCISES, SEED_MUSCLE_GROUPS } from './seed-data';

const prisma = new PrismaClient();

async function seedCatalog(): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const muscleGroupIdByCode = new Map<string, string>();

    for (const muscleGroup of SEED_MUSCLE_GROUPS) {
      const savedMuscleGroup = await tx.muscleGroup.upsert({
        where: { code: muscleGroup.code },
        create: {
          code: muscleGroup.code,
          name: muscleGroup.name,
          isActive: true,
        },
        update: {
          name: muscleGroup.name,
          isActive: true,
          updatedAt: new Date(),
        },
      });
      muscleGroupIdByCode.set(savedMuscleGroup.code, savedMuscleGroup.id);
    }

    for (const exercise of SEED_EXERCISES) {
      const savedExercise = await tx.exercise.upsert({
        where: { code: exercise.code },
        create: {
          code: exercise.code,
          name: exercise.name,
          description: exercise.description,
          exerciseType: exercise.exerciseType,
          isActive: true,
        },
        update: {
          name: exercise.name,
          description: exercise.description,
          isActive: true,
          updatedAt: new Date(),
        },
      });

      for (const mapping of exercise.muscleGroups) {
        const muscleGroupId = muscleGroupIdByCode.get(mapping.muscleGroupCode);
        if (!muscleGroupId) {
          throw new Error(
            `Seed data references unknown muscle group ${mapping.muscleGroupCode}`,
          );
        }

        await tx.exerciseMuscleGroup.upsert({
          where: {
            exerciseId_muscleGroupId: {
              exerciseId: savedExercise.id,
              muscleGroupId,
            },
          },
          create: {
            exerciseId: savedExercise.id,
            muscleGroupId,
            role: mapping.role,
          },
          update: {
            role: mapping.role,
          },
        });
      }
    }
  });
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required to seed the catalog');
  }

  await seedCatalog();
}

main()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Seed failed';
    console.error(message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
