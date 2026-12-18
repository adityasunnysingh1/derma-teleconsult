import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { catalogQuerySchema, slotsQuerySchema } from '@derma/contracts';
import type { CatalogQuery, SlotsQuery } from '@derma/contracts';
import { Public } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AvailabilityService } from './availability.service';

@Controller('doctors')
export class CatalogController {
  constructor(private readonly svc: AvailabilityService) {}

  @Public()
  @Get()
  catalog(@Query(new ZodValidationPipe(catalogQuerySchema)) query: CatalogQuery) {
    return this.svc.catalog(query.mode);
  }

  @Public()
  @Get(':id/slots')
  slots(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodValidationPipe(slotsQuerySchema)) query: SlotsQuery) {
    return this.svc.getSlots(id, query);
  }
}