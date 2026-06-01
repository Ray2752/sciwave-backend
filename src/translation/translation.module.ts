import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TranslationService } from './translation.service';
import { TranslationController } from './translation.controller';
import { Resource } from '../resources/entities/resource.entity';
import { Language } from '../languages/entities/language.entity';
import { Category } from '../categories/entities/category.entity';
import { ResourcesModule } from '../resources/resources.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Resource, Language, Category]),
    ResourcesModule,
  ],
  controllers: [TranslationController],
  providers: [TranslationService],
})
export class TranslationModule {}
