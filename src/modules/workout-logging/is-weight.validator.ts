import {
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import Decimal from 'decimal.js';
import {
  MAX_ORIGINAL_WEIGHT,
  MAX_WEIGHT_DECIMAL_PLACES,
  MIN_WEIGHT,
} from './workout-logging.constants';

@ValidatorConstraint({ name: 'isWorkoutWeight', async: false })
export class IsWorkoutWeightConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return false;
    }

    if (value < MIN_WEIGHT || value > MAX_ORIGINAL_WEIGHT) {
      return false;
    }

    const decimalWeight = new Decimal(value.toString());
    if (decimalWeight.isNaN() || !decimalWeight.isFinite()) {
      return false;
    }

    const decimalPlaces = decimalWeight.decimalPlaces();
    return decimalPlaces === null || decimalPlaces <= MAX_WEIGHT_DECIMAL_PLACES;
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must be a finite number between ${MIN_WEIGHT} and ${MAX_ORIGINAL_WEIGHT} with at most ${MAX_WEIGHT_DECIMAL_PLACES} decimal places`;
  }
}
