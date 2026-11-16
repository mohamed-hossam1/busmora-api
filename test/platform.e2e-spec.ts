import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Type } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsString,
  ValidateNested,
} from 'class-validator';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { configureHttp } from '../src/platform/http/configure-http.js';
import { REQUEST_ID_HEADER } from '../src/platform/http/request-id.middleware.js';
import type { RequestWithRequestId } from '../src/platform/http/request-id.middleware.js';

class AddressDto {
  @IsString()
  @IsNotEmpty()
  city: string;
}

class ItemDto {
  @IsString()
  @IsNotEmpty()
  sku: string;
}

class CreateExampleDto {
  @IsEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsInt()
  quantity: number;

  @ValidateNested()
  @Type(() => AddressDto)
  address: AddressDto;

  @ValidateNested({ each: true })
  @Type(() => ItemDto)
  items: ItemDto[];
}

@Controller('contract')
class ContractTestController {
  @Post('examples')
  create(@Body() dto: CreateExampleDto) {
    return { id: 'example-1', name: dto.name };
  }

  @Get('created')
  @HttpCode(HttpStatus.CREATED)
  created() {
    return { id: 'example-1', name: 'Example' };
  }

  @Get('accepted')
  @HttpCode(HttpStatus.ACCEPTED)
  accepted() {
    return { taskId: 'task-1', status: 'requested' };
  }

  @Get('no-content')
  @HttpCode(HttpStatus.NO_CONTENT)
  noContent(): void {}

  @Get('context')
  async context(@Req() request: RequestWithRequestId) {
    await Promise.resolve();
    return { requestId: request.requestId };
  }

  @Get('http-error/:status')
  httpError(@Param('status') status: string): never {
    throw new HttpException(
      `sensitive internal detail ${status}`,
      Number(status),
    );
  }

  @Get('unexpected-error')
  unexpectedError(): never {
    throw new Error('database password=super-secret');
  }
}

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const HTTP_ERROR_CASES = [
  { status: 400, code: 'BAD_REQUEST', messageKey: 'errors.badRequest' },
  { status: 401, code: 'UNAUTHORIZED', messageKey: 'errors.unauthorized' },
  { status: 403, code: 'FORBIDDEN', messageKey: 'errors.forbidden' },
  { status: 404, code: 'NOT_FOUND', messageKey: 'errors.notFound' },
  { status: 409, code: 'CONFLICT', messageKey: 'errors.conflict' },
  {
    status: 422,
    code: 'PRECONDITION_FAILED',
    messageKey: 'errors.preconditionFailed',
  },
  { status: 429, code: 'RATE_LIMITED', messageKey: 'errors.rateLimited' },
  { status: 418, code: 'INTERNAL_ERROR', messageKey: 'errors.internal' },
  { status: 502, code: 'INTERNAL_ERROR', messageKey: 'errors.internal' },
  {
    status: 500,
    code: 'INTERNAL_ERROR',
    messageKey: 'errors.internal',
  },
  {
    status: 503,
    code: 'DEPENDENCY_UNAVAILABLE',
    messageKey: 'errors.dependencyUnavailable',
  },
] as const;

describe('API foundations (e2e)', () => {
  let app: INestApplication<App>;
  let loggerErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeAll(async () => {
    loggerErrorSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    const moduleRef = await Test.createTestingModule({
      controllers: [ContractTestController],
    }).compile();

    app = moduleRef.createNestApplication();
    configureHttp(app);
    await app.init();
  });

  beforeEach(() => {
    loggerErrorSpy.mockClear();
  });

  afterAll(async () => {
    await app.close();
    loggerErrorSpy.mockRestore();
  });

  it('returns direct resource responses under /v1 with a correlation ID', async () => {
    const response = await request(app.getHttpServer())
      .get('/v1/contract/created')
      .expect(201);

    expect(response.body).toEqual({
      id: 'example-1',
      name: 'Example',
    });
    expect(response.body).not.toHaveProperty('success');
    expect(response.body).not.toHaveProperty('data');
    expect(response.headers[REQUEST_ID_HEADER.toLowerCase()]).toMatch(UUID_V4);
  });

  it('ignores a client-provided request identifier', async () => {
    const response = await request(app.getHttpServer())
      .get('/v1/contract/created')
      .set(REQUEST_ID_HEADER, 'client-supplied-id')
      .expect(201);

    expect(response.headers[REQUEST_ID_HEADER.toLowerCase()]).toMatch(UUID_V4);
    expect(response.headers[REQUEST_ID_HEADER.toLowerCase()]).not.toBe(
      'client-supplied-id',
    );
  });

  it('keeps the correlation ID on the request across async work', async () => {
    const response = await request(app.getHttpServer())
      .get('/v1/contract/context')
      .expect(200);

    expect(response.body.requestId).toBe(
      response.headers[REQUEST_ID_HEADER.toLowerCase()],
    );
  });

  it('assigns a different correlation ID to each concurrent request', async () => {
    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        request(app.getHttpServer()).get('/v1/contract/context').expect(200),
      ),
    );
    const ids = responses.map((response) => {
      const id = response.headers[REQUEST_ID_HEADER.toLowerCase()];
      expect(id).toMatch(UUID_V4);
      expect(response.body.requestId).toBe(id);
      return id;
    });

    expect(new Set(ids).size).toBe(responses.length);
  });

  it('accepts a valid DTO and returns the created resource directly', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/contract/examples')
      .send({
        email: 'example@example.com',
        name: 'Example',
        quantity: 2,
        address: { city: 'Cairo' },
        items: [{ sku: 'sku-1' }],
      })
      .expect(201);

    expect(response.body).toEqual({ id: 'example-1', name: 'Example' });
    expect(response.headers[REQUEST_ID_HEADER.toLowerCase()]).toMatch(UUID_V4);
  });

  it('returns 204 without a response body', async () => {
    const response = await request(app.getHttpServer())
      .get('/v1/contract/no-content')
      .expect(204);

    expect(response.text).toBe('');
    expect(response.body).toEqual({});
  });

  it('returns asynchronous operation references directly with 202', async () => {
    const response = await request(app.getHttpServer())
      .get('/v1/contract/accepted')
      .expect(202);

    expect(response.body).toEqual({
      taskId: 'task-1',
      status: 'requested',
    });
  });

  it('maps a malformed JSON body to BAD_REQUEST without parser details', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/contract/examples')
      .set('Content-Type', 'application/json')
      .send('{"email":')
      .expect(400);

    expect(response.body).toEqual({
      error: {
        code: 'BAD_REQUEST',
        messageKey: 'errors.badRequest',
        details: {},
        correlationId: response.headers[REQUEST_ID_HEADER.toLowerCase()],
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('JSON');
    expect(loggerErrorSpy).not.toHaveBeenCalled();
  });

  it('returns safe, field-level validation errors', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/contract/examples')
      .send({
        email: 'not-an-email',
        name: 'Example',
        quantity: '2',
        address: {
          city: 42,
          extra: true,
        },
        items: [{ sku: 'ok' }, { sku: '' }],
        password: 'should-not-be-echoed',
      })
      .expect(400);

    const correlationId = response.headers[REQUEST_ID_HEADER.toLowerCase()];

    expect(response.body).toEqual({
      error: {
        code: 'VALIDATION_FAILED',
        messageKey: 'errors.validationFailed',
        details: {
          fields: expect.arrayContaining([
            { path: 'email', code: 'INVALID_EMAIL' },
            { path: 'quantity', code: 'INVALID_TYPE' },
            { path: 'address.city', code: 'INVALID_TYPE' },
            { path: 'address.extra', code: 'UNKNOWN_PROPERTY' },
            { path: 'items[1].sku', code: 'REQUIRED' },
            { path: 'password', code: 'UNKNOWN_PROPERTY' },
          ]),
        },
        correlationId,
      },
    });

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain('should-not-be-echoed');
    expect(serialized).not.toContain('not-an-email');
    expect(serialized).not.toContain('must be');
    expect(loggerErrorSpy).not.toHaveBeenCalled();
  });

  it.each(HTTP_ERROR_CASES)(
    'maps HTTP $status to $code',
    async ({ status, code, messageKey }) => {
      const response = await request(app.getHttpServer())
        .get(`/v1/contract/http-error/${status}`)
        .expect(status);

      expect(response.body).toEqual({
        error: {
          code,
          messageKey,
          details: {},
          correlationId: response.headers[REQUEST_ID_HEADER.toLowerCase()],
        },
      });
      expect(JSON.stringify(response.body)).not.toContain(
        'sensitive internal detail',
      );
    },
  );

  it('hides unexpected exception details and logs them once', async () => {
    const response = await request(app.getHttpServer())
      .get('/v1/contract/unexpected-error')
      .expect(500);

    expect(response.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        messageKey: 'errors.internal',
        details: {},
        correlationId: response.headers[REQUEST_ID_HEADER.toLowerCase()],
      },
    });

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain('super-secret');
    expect(serialized).not.toContain('database password');
    expect(serialized).not.toContain('stack');

    expect(loggerErrorSpy).toHaveBeenCalledTimes(1);
    expect(loggerErrorSpy.mock.calls[0][0]).toContain(
      `correlationId=${response.headers[REQUEST_ID_HEADER.toLowerCase()]}`,
    );
    expect(loggerErrorSpy.mock.calls[0][1]).not.toContain('super-secret');
  });

  it('does not duplicate the version prefix', async () => {
    await request(app.getHttpServer()).get('/contract/created').expect(404);
    await request(app.getHttpServer())
      .get('/v1/v1/contract/created')
      .expect(404);
  });
});
