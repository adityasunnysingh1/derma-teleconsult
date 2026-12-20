import { Body, Controller, Get, HttpCode, Patch, Query, Req, UseGuards } from '@nestjs/common';
import { discoveryQuerySchema, doctorProfileEditSchema } from '@derma/contracts';
import type { DiscoveryQuery, DoctorProfileEditInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser, Public } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { DiscoveryService } from './discovery.service';

@Controller('doctors')
@UseGuards(RolesGuard)
export class DiscoveryController {
  constructor(private readonly svc: DiscoveryService) {}

  @Public()
  @Get('search')
  search(@Query(new ZodValidationPipe(discoveryQuerySchema)) query: DiscoveryQuery) { return this.svc.search(query); }

  @Roles('DOCTOR')
  @Patch('me/profile')
  @HttpCode(200)
  editMe(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(doctorProfileEditSchema)) body: DoctorProfileEditInput, @Req() req: AuthedRequest) { return this.svc.updateMe(user, body, req.ip); }
}