import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { calculateSessionPersonalRecordCandidates } from './personal-record-calculator';
import { toNewPersonalRecordResponse } from './personal-records.mapper';
import { PersonalRecordsRepository } from './personal-records.repository';
import {
  NewPersonalRecordResponse,
  SessionPrEvaluationInput,
} from './personal-records.types';

type TransactionClient = Prisma.TransactionClient;

@Injectable()
export class PersonalRecordsService {
  constructor(
    private readonly personalRecordsRepository: PersonalRecordsRepository,
  ) {}

  async evaluateAndPersistSessionPrs(
    tx: TransactionClient,
    input: SessionPrEvaluationInput,
  ): Promise<NewPersonalRecordResponse[]> {
    const candidates = calculateSessionPersonalRecordCandidates(input);
    const newPersonalRecords: NewPersonalRecordResponse[] = [];

    for (const candidate of candidates) {
      const upserted = await this.personalRecordsRepository.upsertIfBetter(
        tx,
        input.userId,
        candidate,
      );
      if (!upserted) {
        continue;
      }

      await this.personalRecordsRepository.insertHistory(
        tx,
        input.userId,
        candidate,
      );
      newPersonalRecords.push(toNewPersonalRecordResponse(upserted));
    }

    return newPersonalRecords;
  }
}
