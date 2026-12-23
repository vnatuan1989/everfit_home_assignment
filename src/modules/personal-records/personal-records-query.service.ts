import { BadRequestException, Injectable } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { ExerciseCatalogService } from '../exercise-catalog/exercise-catalog.service';
import { ExerciseType } from '../exercise-catalog/exercise-catalog.types';
import { UnitConversionService } from '../unit-conversion/unit-conversion.service';
import { ListPersonalRecordsQueryDto } from './list-personal-records-query.dto';
import { PersonalRecordsCompareQueryDto } from './personal-records-compare-query.dto';
import { PersonalRecordsHistoryQueryDto } from './personal-records-history-query.dto';
import { calculateBestCandidateForMetric } from './personal-record-calculator';
import {
  BODYWEIGHT_METRIC_TYPES,
  EMPTY_PERIOD_COMPARISON_MESSAGE,
  EMPTY_PERSONAL_RECORD_HISTORY_MESSAGE,
  EMPTY_PERSONAL_RECORDS_MESSAGE,
  WEIGHTED_METRIC_TYPES,
} from './personal-records.constants';
import { PersonalRecordsRepository } from './personal-records.repository';
import {
  PeriodBestComparisonMetric,
  PeriodBestMetricValue,
  PersonalRecordCandidate,
  PrMetricType,
  SessionPrEvaluationInput,
} from './personal-records.types';
import {
  assertValidPeriodRange,
  parsePeriodFromDate,
  parsePeriodToDate,
} from './period-date-range.util';
import { calculatePeriodDelta } from './period-best.util';
import { convertMetricForDisplay, resolveDisplayUnit } from './pr-display.util';

@Injectable()
export class PersonalRecordsQueryService {
  constructor(
    private readonly personalRecordsRepository: PersonalRecordsRepository,
    private readonly unitConversionService: UnitConversionService,
    private readonly exerciseCatalogService: ExerciseCatalogService,
    private readonly appConfigService: AppConfigService,
  ) {}

  async findSnapshots(userId: string, query: ListPersonalRecordsQueryDto) {
    const normalizedUserId = userId.toLowerCase();
    const displayUnit = resolveDisplayUnit(
      query.unit,
      this.unitConversionService,
    );
    const exerciseId = await this.resolveSnapshotExerciseId(query);
    if (exerciseId === null) {
      return {
        userId: normalizedUserId,
        displayUnit,
        records: null,
        message: EMPTY_PERSONAL_RECORDS_MESSAGE,
      };
    }

    const snapshots = await this.personalRecordsRepository.findActiveSnapshots({
      userId: normalizedUserId,
      exerciseId,
    });

    if (snapshots.length === 0) {
      return {
        userId: normalizedUserId,
        displayUnit,
        records: null,
        message: EMPTY_PERSONAL_RECORDS_MESSAGE,
      };
    }

    const recordsByExercise = new Map<
      string,
      {
        exerciseId: string;
        exerciseCode: string;
        exerciseName: string;
        exerciseType: string;
        metrics: Record<string, unknown>;
      }
    >();

    for (const snapshot of snapshots) {
      const metricType = toMetricType(snapshot.metricType);
      const converted = convertMetricForDisplay(
        metricType,
        snapshot.bestValue.toString(),
        snapshot.unit,
        displayUnit,
        this.unitConversionService,
      );
      const existing = recordsByExercise.get(snapshot.exerciseId) ?? {
        exerciseId: snapshot.exerciseId,
        exerciseCode: snapshot.exercise.code,
        exerciseName: snapshot.exercise.name,
        exerciseType: snapshot.exercise.exerciseType,
        metrics: {},
      };

      existing.metrics[metricType] = {
        value: converted.value,
        unit: converted.unit,
        achievedAt: snapshot.achievedAt.toISOString(),
        sourceSessionId: snapshot.sourceSessionId,
        sourceSetId: snapshot.sourceSetId,
      };
      recordsByExercise.set(snapshot.exerciseId, existing);
    }

    return {
      userId: normalizedUserId,
      displayUnit,
      records: [...recordsByExercise.values()],
      message: null,
    };
  }

  async findHistory(userId: string, query: PersonalRecordsHistoryQueryDto) {
    const normalizedUserId = userId.toLowerCase();
    const normalizedExerciseId = query.exerciseId.toLowerCase();
    const displayUnit = resolveDisplayUnit(
      query.unit,
      this.unitConversionService,
    );
    const historyRows = await this.personalRecordsRepository.findHistory({
      userId: normalizedUserId,
      exerciseId: normalizedExerciseId,
      metricType: query.metricType,
      includeInvalidated: query.includeInvalidated === true,
      take: this.appConfigService.maxPageLimit,
    });

    const data = historyRows.map((row) => {
      const converted = convertMetricForDisplay(
        toMetricType(row.metricType),
        row.achievedValue.toString(),
        row.unit,
        displayUnit,
        this.unitConversionService,
      );

      return {
        id: row.id,
        metricType: row.metricType,
        value: converted.value,
        unit: converted.unit,
        achievedAt: row.achievedAt.toISOString(),
        sourceSessionId: row.sourceSessionId,
        sourceSetId: row.sourceSetId,
        invalidatedAt: row.invalidatedAt
          ? row.invalidatedAt.toISOString()
          : null,
      };
    });

    return {
      userId: normalizedUserId,
      exerciseId: normalizedExerciseId,
      displayUnit,
      data,
      message: data.length === 0 ? EMPTY_PERSONAL_RECORD_HISTORY_MESSAGE : null,
    };
  }

  async comparePeriods(userId: string, query: PersonalRecordsCompareQueryDto) {
    const normalizedUserId = userId.toLowerCase();
    const normalizedExerciseId = query.exerciseId.toLowerCase();
    const displayUnit = resolveDisplayUnit(
      query.unit,
      this.unitConversionService,
    );
    const currentFrom = parsePeriodFromDate(query.currentFrom, 'currentFrom');
    const currentTo = parsePeriodToDate(query.currentTo, 'currentTo');
    const previousFrom = parsePeriodFromDate(
      query.previousFrom,
      'previousFrom',
    );
    const previousTo = parsePeriodToDate(query.previousTo, 'previousTo');
    assertValidPeriodRange(currentFrom, currentTo, 'currentFrom', 'currentTo');
    assertValidPeriodRange(
      previousFrom,
      previousTo,
      'previousFrom',
      'previousTo',
    );

    const exercise =
      await this.personalRecordsRepository.findExerciseById(
        normalizedExerciseId,
      );
    if (!exercise) {
      throw new BadRequestException('exerciseId was not found');
    }

    const exerciseType = toExerciseType(exercise.exerciseType);
    const metricTypes =
      exerciseType === 'BODYWEIGHT'
        ? BODYWEIGHT_METRIC_TYPES
        : WEIGHTED_METRIC_TYPES;

    const [currentSessions, previousSessions, snapshots] = await Promise.all([
      this.personalRecordsRepository.findActiveSessionsForExercise({
        userId: normalizedUserId,
        exerciseId: normalizedExerciseId,
        fromDate: currentFrom,
        toDate: currentTo,
      }),
      this.personalRecordsRepository.findActiveSessionsForExercise({
        userId: normalizedUserId,
        exerciseId: normalizedExerciseId,
        fromDate: previousFrom,
        toDate: previousTo,
      }),
      this.personalRecordsRepository.findActiveSnapshots({
        userId: normalizedUserId,
        exerciseId: normalizedExerciseId,
      }),
    ]);

    const currentInputs = currentSessions.map((session) =>
      toSessionEvaluationInput(normalizedUserId, session),
    );
    const previousInputs = previousSessions.map((session) =>
      toSessionEvaluationInput(normalizedUserId, session),
    );
    const snapshotByMetric = new Map(
      snapshots.map((snapshot) => [snapshot.metricType, snapshot]),
    );

    const comparison: Record<string, PeriodBestComparisonMetric> = {};
    for (const metricType of metricTypes) {
      const currentBest = calculateBestCandidateForMetric(
        currentInputs,
        normalizedExerciseId,
        metricType,
      );
      const previousBest = calculateBestCandidateForMetric(
        previousInputs,
        normalizedExerciseId,
        metricType,
      );
      const currentDisplay = toPeriodBestValue(
        currentBest,
        displayUnit,
        this.unitConversionService,
      );
      const previousDisplay = toPeriodBestValue(
        previousBest,
        displayUnit,
        this.unitConversionService,
      );
      const delta = calculatePeriodDelta(
        currentDisplay ? currentDisplay.value.toString() : null,
        previousDisplay ? previousDisplay.value.toString() : null,
      );
      const snapshot = snapshotByMetric.get(metricType);

      comparison[metricType] = {
        current: currentDisplay,
        previous: previousDisplay,
        delta: delta.delta === null ? null : Number(delta.delta),
        deltaPercent:
          delta.deltaPercent === null ? null : Number(delta.deltaPercent),
        isAllTimePR: Boolean(
          currentBest &&
          snapshot &&
          currentBest.value === snapshot.bestValue.toFixed(4),
        ),
      };
    }

    const hasEmptyPeriod =
      currentSessions.length === 0 || previousSessions.length === 0;

    return {
      userId: normalizedUserId,
      exerciseId: normalizedExerciseId,
      exerciseName: exercise.name,
      displayUnit,
      currentPeriod: {
        from: currentFrom.responseInstant.toISOString(),
        to: currentTo.responseInstant.toISOString(),
      },
      previousPeriod: {
        from: previousFrom.responseInstant.toISOString(),
        to: previousTo.responseInstant.toISOString(),
      },
      comparison,
      message: hasEmptyPeriod ? EMPTY_PERIOD_COMPARISON_MESSAGE : null,
    };
  }

  private async resolveSnapshotExerciseId(
    query: ListPersonalRecordsQueryDto,
  ): Promise<string | undefined | null> {
    if (!query.exerciseCode) {
      return query.exerciseId?.toLowerCase();
    }

    const catalogExercise = await this.exerciseCatalogService.findActiveByCode(
      query.exerciseCode,
    );
    if (!catalogExercise) {
      return null;
    }

    if (
      query.exerciseId &&
      query.exerciseId.toLowerCase() !== catalogExercise.id.toLowerCase()
    ) {
      return null;
    }

    return catalogExercise.id.toLowerCase();
  }
}

function toPeriodBestValue(
  candidate: PersonalRecordCandidate | null,
  displayUnit: string,
  unitConversionService: UnitConversionService,
): PeriodBestMetricValue | null {
  if (!candidate) {
    return null;
  }

  const converted = convertMetricForDisplay(
    candidate.metricType,
    candidate.value,
    candidate.unit,
    displayUnit,
    unitConversionService,
  );

  return {
    value: converted.value,
    achievedAt: candidate.achievedAt.toISOString(),
    sourceSessionId: candidate.sourceSessionId,
  };
}

function toSessionEvaluationInput(
  userId: string,
  session: {
    id: string;
    workoutDate: Date;
    workoutExercises: Array<{
      exerciseId: string;
      exerciseTypeSnapshot: string;
      workoutSets: Array<{
        id: string;
        reps: number;
        weightKg: { toFixed(digits: number): string };
      }>;
    }>;
  },
): SessionPrEvaluationInput {
  return {
    userId,
    sessionId: session.id,
    workoutDate: session.workoutDate,
    exercises: session.workoutExercises.map((exercise) => ({
      exerciseId: exercise.exerciseId,
      exerciseType: toExerciseType(exercise.exerciseTypeSnapshot),
      sets: exercise.workoutSets.map((set) => ({
        setId: set.id,
        reps: set.reps,
        weightKg: set.weightKg.toFixed(4),
      })),
    })),
  };
}

function toMetricType(value: string): PrMetricType {
  if (
    value === 'MAX_WEIGHT' ||
    value === 'MAX_SET_VOLUME' ||
    value === 'ESTIMATED_1RM' ||
    value === 'MAX_REPS' ||
    value === 'MAX_SESSION_REPS'
  ) {
    return value;
  }

  throw new Error(`Unsupported personal record metric type '${value}'`);
}

function toExerciseType(value: string): ExerciseType {
  if (value === 'WEIGHTED' || value === 'BODYWEIGHT') {
    return value;
  }

  throw new Error(`Unsupported exercise type snapshot '${value}'`);
}
