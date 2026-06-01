import { Controller, Get, Post, Param } from '@nestjs/common';
import { TranslationService } from './translation.service';
import { ResourcesService } from '../resources/resources.service';

@Controller('resources')
export class TranslationController {
  constructor(
    private readonly translationService: TranslationService,
    private readonly resourcesService: ResourcesService,
  ) {}

  @Get()
  findAll() {
    return this.resourcesService.findAllAdmin();
  }

  @Post(':id/translate')
  translate(@Param('id') id: string) {
    return this.translationService.translateResource(id);
  }
}
