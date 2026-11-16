import { Controller, Get } from '@nestjs/common';
import { AppService, type AppResponse } from './app.service.js';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): AppResponse {
    return this.appService.getHello();
  }
}
