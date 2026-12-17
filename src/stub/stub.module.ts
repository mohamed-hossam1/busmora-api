import { Module } from '@nestjs/common';
import { DatabaseModule } from '../platform/database/database.module.js';
import { StubController, StubEnvironmentGuard } from './stub.controller.js';
import { StubPingService } from './services/ping/stub-ping.service.js';
import { StubRepository } from './stub.repository.js';
import { StubStreamService } from './services/stream/stub-stream.service.js';
import { StubRecordService, StubService } from './services/core/stub.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [StubController],
  providers: [
    StubRepository,
    StubRecordService,
    StubService,
    StubPingService,
    StubStreamService,
    StubEnvironmentGuard,
  ],
})
export class StubModule {}
