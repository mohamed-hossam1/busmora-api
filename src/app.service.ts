import { Injectable } from '@nestjs/common';

export interface AppResponse {
  readonly message: string;
}

@Injectable()
export class AppService {
  getHello(): AppResponse {
    return { message: 'Hello World!' };
  }
}
