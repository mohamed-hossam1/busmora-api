import { Injectable } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';

export class AppResponse {
  @ApiProperty({
    description: 'Welcome message returned by the API root endpoint.',
    example: 'Hello World!',
  })
  readonly message: string;
}

@Injectable()
export class AppService {
  getHello(): AppResponse {
    return { message: 'Hello World!' };
  }
}
