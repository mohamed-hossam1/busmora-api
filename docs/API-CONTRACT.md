# API contract

This is the reference for HTTP request and response conventions. Shared setup
lives in `src/platform/http/configure-http.ts` and is used by production and tests.

## Requests and successful responses

- Routes use Nest URI versioning: `/v1/...`. Do not add a second version prefix.
- Send JSON with camelCase properties, directly in the body without a `data` wrapper.
- Define a DTO per endpoint; validation runs before the controller.
- Controllers return resources directly. There is no global success envelope.
- Use 200 for reads/updates, 201 for creation, 204 for deletion without a body,
  and 202 for accepted asynchronous work with an operation or task reference.

Example success (200):

```json
{ "id": "123", "name": "Example" }
```

## Errors

Every HTTP error uses this shape:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "messageKey": "errors.validationFailed",
    "details": {
      "fields": [{ "path": "email", "code": "INVALID_EMAIL" }]
    },
    "correlationId": "server-generated-uuid"
  }
}
```

Clients branch on stable UPPER_SNAKE_CASE codes and translate `messageKey` into
Arabic or English. Never parse exception messages. `details` is `{}` unless there
are validation fields. Submitted values, raw validation objects, stack traces and
internal exception messages are excluded from responses.

| HTTP status | Default code           | messageKey                   |
| ----------- | ---------------------- | ---------------------------- |
| 400         | BAD_REQUEST            | errors.badRequest            |
| 401         | UNAUTHORIZED           | errors.unauthorized          |
| 403         | FORBIDDEN              | errors.forbidden             |
| 404         | NOT_FOUND              | errors.notFound              |
| 409         | CONFLICT               | errors.conflict              |
| 422         | PRECONDITION_FAILED    | errors.preconditionFailed    |
| 429         | RATE_LIMITED           | errors.rateLimited           |
| 500         | INTERNAL_ERROR         | errors.internal              |
| 503         | DEPENDENCY_UNAVAILABLE | errors.dependencyUnavailable |

DTO failures use 400 / `VALIDATION_FAILED` / `errors.validationFailed`; ordinary
400 exceptions keep `BAD_REQUEST`. Other HTTP exceptions retain their status and
use `INTERNAL_ERROR` / `errors.internal` when there is no explicit status mapping.

Unknown exceptions return HTTP 500 using the same generic HTTP error response:

```json
{
  "error": {
    "code": "INTERNAL_ERROR",
    "messageKey": "errors.internal",
    "details": {},
    "correlationId": "server-generated-uuid"
  }
}
```

The filter logs server failures once using the existing Nest logger, with the
correlation ID and stack frames. Request bodies, headers, query strings and
exception messages are excluded from these logs.

## Error constants and frontend translations

`src/platform/errors/api-errors.ts` is the single registry for response codes and
localization keys. Use `API_ERRORS.BAD_REQUEST` or
`API_ERRORS.BAD_REQUEST.messageKey` instead of writing string literals in
production code. Both the mapper and response types use the exported contract.
The object is `as const`: `ApiErrorCode` and `ApiErrorMessageKey` are unions of
its actual values, so unknown codes/keys are compile-time errors.

The module has no NestJS/server dependencies. A frontend consuming this contract
can require a complete translation dictionary:

```ts
import type { ApiErrorMessageKey } from '<published-api-contract>';

const englishErrors = {
  'errors.badRequest': 'Please check your request.',
  'errors.unauthorized': 'Please sign in.',
  'errors.forbidden': 'You do not have permission.',
  'errors.notFound': 'The resource was not found.',
  'errors.conflict': 'The resource has changed. Please try again.',
  'errors.preconditionFailed': 'This operation cannot be completed.',
  'errors.rateLimited': 'Too many requests. Please try again later.',
  'errors.dependencyUnavailable': 'The service is temporarily unavailable.',
  'errors.validationFailed': 'Please check the highlighted fields.',
  'errors.internal': 'Something went wrong. Please try again.',
} satisfies Record<ApiErrorMessageKey, string>;
```

Do the same for Arabic. When the frontend updates its contract version, an added
key makes incomplete dictionaries fail type checking. The import above is an
integration example, not an existing package: these repositories currently have
no API-contract publishing/sync or frontend API client configured. Centralizing
the registry does not automatically sync separate repositories.

When adding an error, update `API_ERRORS`, add an HTTP mapping if needed, and
coordinate the contract update with the frontend translations. Wire-contract
tests intentionally retain expected literal values to detect accidental renames.

## Request IDs

Middleware generates one UUID with `crypto.randomUUID()` per request, ignoring
client-provided IDs. The ID is stored on `request.requestId`, returned in
`X-Request-Id`, and reused as `error.correlationId`. Code that needs it can accept
the request or pass the ID explicitly; no ambient request context is required.
Middleware runs before body parsing, so malformed JSON also gets an ID.

## Adding request DTOs

Use `class-validator` decorators on every accepted property. Validation transforms
DTO instances, rejects unknown properties, and disables implicit type conversion:
the string `"2"` is rejected for an integer field. Nested objects need both
`@ValidateNested()` and `@Type(() => ChildDto)`; arrays use
`@ValidateNested({ each: true })`.

```ts
import { IsEmail, IsInt } from 'class-validator';

export class CreateExampleDto {
  @IsEmail()
  email: string;

  @IsInt()
  quantity: number;
}
```

Use `@Body() dto: CreateExampleDto` in the endpoint. Keep business logic in its
own service. Nested validation paths use `address.city` and `items[0].sku`.
Constraint codes are defined in `validation.pipe.ts`; unrecognized constraints
use `INVALID_VALUE` without exposing their messages.

## Throwing HTTP errors

Use Nest's existing HTTP exceptions at the application/HTTP boundary, for example:

```ts
throw new NotFoundException(); // 404 / NOT_FOUND
throw new ConflictException(); // 409 / CONFLICT
throw new UnprocessableEntityException(); // 422 / PRECONDITION_FAILED
```

There is no separate domain-error hierarchy or domain-code registry. The mapper
uses the HTTP status to select the response code and localization key. Validation
keeps field-level details; other exception messages/bodies are not forwarded.
Unexpected failures become HTTP 500, are logged, and use `INTERNAL_ERROR` with empty
details. Add a mapping in `INTERNAL_ERRORS` only when another status needs a specific
code/key from `API_ERRORS`, and cover the resulting response with an HTTP test.

## Files

| File                             | Responsibility                                         |
| -------------------------------- | ------------------------------------------------------ |
| `http/configure-http.ts`         | Register versioning, middleware, validation and filter |
| `http/request-id.middleware.ts`  | Generate and attach a request ID                       |
| `http/validation.pipe.ts`        | Configure validation and extract safe field errors     |
| `errors/api-errors.ts`           | Central error constants and exported contract types    |
| `errors/error-mapper.ts`         | Map exceptions to status, code and localization key    |
| `errors/api-exception.filter.ts` | Log server failures and send the error response        |
| `errors/api-error-response.ts`   | Define response and validation field types             |

`src/platform/http/validation.pipe.spec.ts` tests field mapping;
`test/platform.e2e-spec.ts` tests the HTTP contract using test-only endpoints.
