import { Controller, Get, Inject, Res, VERSION_NEUTRAL } from '@nestjs/common';
import type { Response } from 'express';
import type { Pool } from 'pg';
import { ApiOkResponse, ApiServiceUnavailableResponse } from '@nestjs/swagger';
import { DATABASE_POOL } from '../database/database.constants.js';
import {
  LiveHealthResponseDto,
  ReadyHealthResponseDto,
  UnavailableHealthResponseDto,
} from './health-response.dto.js';

@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  @Get('live')
  @ApiOkResponse({ type: LiveHealthResponseDto })
  live(): LiveHealthResponseDto {
    return { status: 'live', role: 'api-http' } satisfies LiveHealthResponseDto;
  }

  @Get('ready')
  @ApiOkResponse({ type: ReadyHealthResponseDto })
  @ApiServiceUnavailableResponse({ type: UnavailableHealthResponseDto })
  async ready(
    @Res({ passthrough: true }) response: Response,
  ): Promise<ReadyHealthResponseDto | UnavailableHealthResponseDto> {
    try {
      await this.pool.query('SELECT 1');
      return {
        status: 'ready',
        role: 'api-http',
        checks: { postgres: { ok: true } },
      } satisfies ReadyHealthResponseDto;
    } catch {
      response.status(503);
      return {
        status: 'not_ready',
        role: 'api-http',
        checks: { postgres: { ok: false } },
      } satisfies UnavailableHealthResponseDto;
    }
  }
}
