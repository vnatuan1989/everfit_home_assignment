import { ApiProperty } from '@nestjs/swagger';
import { CatalogMuscleGroup } from './exercise-catalog.types';

export class CatalogMuscleGroupDto implements CatalogMuscleGroup {
  @ApiProperty({ example: 'b1b2c3d4-e5f6-4789-abcd-1234567890ab' })
  id!: string;

  @ApiProperty({ example: 'CHEST' })
  code!: string;

  @ApiProperty({ example: 'Chest' })
  name!: string;

  @ApiProperty({ example: true })
  isActive!: boolean;
}

export class ListMuscleGroupsResponseDto {
  @ApiProperty({ type: [CatalogMuscleGroupDto] })
  data!: CatalogMuscleGroupDto[];
}
