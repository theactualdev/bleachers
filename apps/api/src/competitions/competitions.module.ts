import { Module } from '@nestjs/common';
import { CompetitionsController } from './competitions.controller.js';
import { PublicCompetitionsController } from './public-competitions.controller.js';
import { CompetitionsService } from './competitions.service.js';

@Module({
  controllers: [CompetitionsController, PublicCompetitionsController],
  providers: [CompetitionsService],
  exports: [CompetitionsService],
})
export class CompetitionsModule {}
