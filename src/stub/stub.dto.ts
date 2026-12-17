import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class StubStartDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Workspace identifier owning the stub run.',
  })
  @IsUUID()
  workspace_id: string;

  @ApiProperty({
    minLength: 1,
    maxLength: 128,
    description: 'Trace identifier propagated across API and Python roles.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  trace_id: string;

  @ApiPropertyOptional({
    enum: ['succeed', 'sleep_then_succeed', 'fail'],
    description: 'Controllable stub workflow behavior.',
  })
  @IsOptional()
  @IsIn(['succeed', 'sleep_then_succeed', 'fail'])
  test_mode?: 'succeed' | 'sleep_then_succeed' | 'fail';

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 600,
    description: 'Sleep duration in seconds for sleep_then_succeed.',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(600)
  sleep_seconds?: number;
}

export class StubStartResponseDto {
  @ApiProperty({ format: 'uuid' })
  run_id: string;

  @ApiProperty({ enum: ['accepted'] })
  status: 'accepted';

  @ApiProperty()
  stream_url: string;
}

export class StubPingDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  workspace_id: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  user_id: string;

  @ApiProperty({ minLength: 1, maxLength: 128 })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  trace_id: string;
}

export class StubPingResponseDto {
  @ApiProperty()
  role: string;

  @ApiProperty()
  service_version: string;

  @ApiProperty()
  contracts_version: string;

  @ApiProperty()
  trace_id: string;

  @ApiProperty({ format: 'uuid' })
  workspace_id: string;

  @ApiProperty({ format: 'uuid' })
  user_id: string;
}
