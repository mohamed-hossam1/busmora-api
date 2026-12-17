import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { postInternalAiJson } from '../../../platform/ai-http/ai-http.client.js';
import { CONFIG_KEYS } from '../../../platform/config/config.keys.js';
import { validateOpenApiSchema } from '../../../platform/contracts/contracts.js';
import type { components, paths } from '../../../platform/contracts/generated/ai-http.js';
import type { StubPingDto } from '../../stub.dto.js';

type PingBody =
  paths['/internal/stub/ping']['post']['requestBody']['content']['application/json'];
export type StubPingResponse = components['schemas']['StubPingResponse'];

@Injectable()
export class StubPingService {
  private readonly logger = new Logger(StubPingService.name);

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  async ping(identity: StubPingDto): Promise<StubPingResponse> {
    const key = this.config.get<string>(CONFIG_KEYS.SERVICE_JWT_PRIVATE_KEY);
    if (!key) {
      this.logger.error('Service JWT private key is not configured');
      throw new ServiceUnavailableException();
    }
    const body: PingBody = { trace_id: identity.trace_id };
    try {
      const result = await postInternalAiJson({
        baseUrl: this.config.getOrThrow<string>(CONFIG_KEYS.AI_HTTP_URL),
        path: '/internal/stub/ping',
        privatePem: key,
        identity,
        body,
        parseResponse: (input) =>
          validateOpenApiSchema('StubPingResponse', input),
      });
      if (
        result.trace_id !== identity.trace_id ||
        result.workspace_id !== identity.workspace_id ||
        result.user_id !== identity.user_id
      ) {
        throw new Error('Internal stub ping identity mismatch');
      }
      return result;
    } catch (error: unknown) {
      const detail =
        error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown';
      this.logger.error(`Internal stub ping failed (${detail})`);
      throw new ServiceUnavailableException({ cause: error });
    }
  }
}
