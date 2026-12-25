import { Module } from '@nestjs/common';
import { PublicTeamsController } from './public-teams.controller.js';
import { TeamsController } from './teams.controller.js';
import { TeamsService } from './teams.service.js';

@Module({
  controllers: [TeamsController, PublicTeamsController],
  providers: [TeamsService],
  exports: [TeamsService],
})
export class TeamsModule {}
