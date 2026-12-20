import { Body, Controller, Get, HttpCode, Patch, Query, Req, UseGuards } from '@nestjs/common';
import { discoveryQuerySchema, doctorProfileEditSchema } from '@derma/contracts';
import type { DiscoveryQuery, DoctorProfileEditInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser, Public } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { DiscoveryService } from './discovery.service';

// Shares the 'doctors' base path with CatalogController. '/search' is a static segment and
// cannot collide with CatalogController's '@Get()' (zero segments) or '@Get(':id/slots')'
// (param + literal); '/me/profile' PATCH joins the existing '/doctors/me/*' family.
@Controller('doctors')
@UseGuards(RolesGuard)
export class DiscoveryController {
  constructor(private readonly svc: DiscoveryService) {}

  // FR-08/09: public discovery. Anonymous callers are allowed (catalog browsing).
  @Public()
  @Get('search')
  search(@Query(new ZodValidationPipe(discoveryQuerySchema)) query: DiscoveryQuery) {
    return this.svc.search(query);
  }

  // FR-10: doctor edits ONLY their own profile (userId is taken from the token, never a param).
  @Roles('DOCTOR')
  @Patch('me/profile')
  @HttpCode(200)
  editMe(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(doctorProfileEditSchema)) body: DoctorProfileEditInput, @Req() req: AuthedRequest) {
    return this.svc.updateMe(user, body, req.ip);
  }
}