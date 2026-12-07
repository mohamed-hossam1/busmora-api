import { Controller, Get, Inject, Res, VERSION_NEUTRAL } from '@nestjs/common';
import type { Response } from 'express';
import type { Pool } from 'pg';
import { DATABASE_POOL } from '../database/database.constants.js';

@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  @Get('live')
  live() {
    return { status: 'live', role: 'api-http' } as const;
  }

  @Get('ready')
  async ready(@Res({ passthrough: true }) response: Response) {
    try {
      await this.pool.query('SELECT 1');
      return {
        status: 'ready',
        role: 'api-http',
        checks: { postgres: { ok: true } },
      } as const;
    } catch {
      response.status(503);
      return {
        status: 'not_ready',
        role: 'api-http',
        checks: { postgres: { ok: false } },
      } as const;
    }
  }
}
