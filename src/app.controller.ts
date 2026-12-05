import { Controller, Get, Inject } from '@nestjs/common';
import {
  ApiInternalServerErrorResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AppService, AppResponse } from './app.service.js';
import { ApiErrorResponseDto } from './platform/errors/api-error-response.dto.js';
import { REQUEST_ID_HEADER } from './platform/http/request-id.middleware.js';

@ApiTags('App')
@Controller()
export class AppController {
  constructor(@Inject(AppService) private readonly appService: AppService) {}

  @Get()
  @ApiOperation({
    summary: 'Get the API welcome message',
    description: 'Returns a direct welcome payload for the API root route.',
  })
  @ApiOkResponse({
    type: AppResponse,
    headers: {
      [REQUEST_ID_HEADER]: {
        description: 'Correlation identifier assigned to the request.',
        schema: { type: 'string', format: 'uuid' },
      },
    },
  })
  @ApiInternalServerErrorResponse({
    description: 'Unexpected server error.',
    type: ApiErrorResponseDto,
  })
  getHello(): AppResponse {
    return this.appService.getHello();
  }
}
