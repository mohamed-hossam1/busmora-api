import { ApiProperty } from '@nestjs/swagger';

class PostgresCheckDto {
  @ApiProperty({ description: 'Whether PostgreSQL answered the readiness probe.' })
  readonly ok!: boolean;
}

class HealthChecksDto {
  @ApiProperty({ type: PostgresCheckDto })
  readonly postgres!: PostgresCheckDto;
}

export class LiveHealthResponseDto {
  @ApiProperty({ enum: ['live'] })
  readonly status!: 'live';

  @ApiProperty({ enum: ['api-http'] })
  readonly role!: 'api-http';
}

export class ReadyHealthResponseDto {
  @ApiProperty({ enum: ['ready'] })
  readonly status!: 'ready';

  @ApiProperty({ enum: ['api-http'] })
  readonly role!: 'api-http';

  @ApiProperty({ type: HealthChecksDto })
  readonly checks!: HealthChecksDto;
}

export class UnavailableHealthResponseDto {
  @ApiProperty({ enum: ['not_ready'] })
  readonly status!: 'not_ready';

  @ApiProperty({ enum: ['api-http'] })
  readonly role!: 'api-http';

  @ApiProperty({ type: HealthChecksDto })
  readonly checks!: HealthChecksDto;
}
