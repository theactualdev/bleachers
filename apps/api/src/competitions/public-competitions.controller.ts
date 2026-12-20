import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { Public } from '../auth/auth.decorators.js';
import { CompetitionsService } from './competitions.service.js';

/** A competition's public page data: table, top scorers and matches, for anyone with the link. */
@Public()
@Controller('public/competitions')
export class PublicCompetitionsController {
  constructor(private readonly competitions: CompetitionsService) {}

  @Get(':id')
  view(@Param('id', ParseUUIDPipe) id: string) {
    return this.competitions.publicView(id);
  }
}
