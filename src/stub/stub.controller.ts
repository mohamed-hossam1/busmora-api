import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Injectable,
  Logger,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
  type CanActivate,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CONFIG_KEYS } from '../platform/config/config.keys.js';
import { ApiErrorResponseDto } from '../platform/errors/api-error-response.dto.js';
// oxlint-disable-next-line typescript/consistent-type-imports -- Nest's reflected DTO metadata needs the class values.
import {
  StubPingDto,
  StubPingResponseDto,
  StubStartDto,
  StubStartResponseDto,
} from './stub.dto.js';
import { StubPingService } from './services/ping/stub-ping.service.js';
import { StubStreamService } from './services/stream/stub-stream.service.js';
import { StubService } from './services/core/stub.service.js';

@Injectable()
export class StubEnvironmentGuard implements CanActivate {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  // stub is development only route 
  canActivate() {
    if (this.config.get(CONFIG_KEYS.APP.NODE_ENV) === 'production')
      throw new ForbiddenException();
    return true;
  }
}

@ApiTags('Stub')
@Controller({ version: '1' })
@UseGuards(StubEnvironmentGuard)
export class StubController {
  private readonly logger = new Logger(StubController.name);

  constructor(
    @Inject(StubService) private readonly stub: StubService,
    @Inject(StubPingService) private readonly stubPing: StubPingService,
    @Inject(StubStreamService) private readonly stubStream: StubStreamService,
  ) {}

  @Post('stub/runs')
  @HttpCode(202)
  @ApiOperation({ summary: 'Start a durable T06 cross-language stub run' })
  @ApiAcceptedResponse({ type: StubStartResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async start(@Body() body: StubStartDto): Promise<StubStartResponseDto> {
    const runId = randomUUID();
    await this.stub.start({
      workspace_id: body.workspace_id,
      trace_id: body.trace_id,
      test_mode: body.test_mode,
      sleep_seconds: body.sleep_seconds,
      run_id: runId,
    });
    return {
      run_id: runId,
      status: 'accepted',
      stream_url: `/v1/streams/stub/${runId}?workspace_id=${body.workspace_id}`,
    };
  }

  @Post('stub/sync-ping')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Execute an authenticated synchronous internal ping to ai-http',
  })
  @ApiOkResponse({ type: StubPingResponseDto })
  @ApiBadRequestResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorResponseDto })
  async ping(@Body() body: StubPingDto): Promise<StubPingResponseDto> {
    return this.stubPing.ping(body);
  }

  @Get('streams/stub/:runId')
  @ApiOperation({
    summary: 'Stream ordered SSE progress events for a stub run',
  })
  @ApiParam({ name: 'runId', format: 'uuid' })
  @ApiQuery({ name: 'workspace_id', required: true, format: 'uuid' })
  @ApiQuery({
    name: 'after',
    required: false,
    description: 'Sequence number or <runId>.<sequence> cursor to replay after.',
  })
  @ApiHeader({
    name: 'last-event-id',
    required: false,
    description: 'SSE reconnect cursor (<runId>.<sequence>).',
  })
  @ApiOkResponse({ description: 'Server-Sent Events stream.' })
  @ApiBadRequestResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async stream(
    @Param('runId', ParseUUIDPipe) runId: string,
    @Query('workspace_id', ParseUUIDPipe) workspaceId: string,
    @Headers('last-event-id') cursor: string | undefined,
    @Query('after') afterQuery: string | undefined,
    @Res() response: Response,
  ) {
    const openEvents = await this.stubStream.openStream(
      workspaceId,
      runId,
      cursor,
      afterQuery,
    );
    response.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    response.flushHeaders();
    const abort = new AbortController();
    response.on('close', () => abort.abort());
    try {
      for await (const chunk of openEvents(abort.signal)) {
        if (response.destroyed) break;
        if (!response.write(chunk)) {
          await once(response, 'drain', { signal: abort.signal });
        }
      }
    } catch (error: unknown) {
      if (!abort.signal.aborted) {
        const name = error instanceof Error ? error.name : typeof error;
        this.logger.error(`Stub SSE stream failed runId=${runId} (${name})`);
      }
    } finally {
      if (!response.writableEnded) {
        response.end();
      }
    }
  }
}
