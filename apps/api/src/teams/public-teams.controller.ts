import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { Public } from '../auth/auth.decorators.js';
import { TeamsService } from './teams.service.js';

/** A team's public page data: its record, results and fixtures, once its club's page is public. */
@Public()
@Controller('public/teams')
export class PublicTeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Get(':id')
  view(@Param('id', ParseUUIDPipe) id: string) {
    return this.teams.publicView(id);
  }
}
