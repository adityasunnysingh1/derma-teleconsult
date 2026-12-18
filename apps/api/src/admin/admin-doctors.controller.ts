import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { adminDoctorListQuerySchema, rejectDoctorSchema } from '@derma/contracts';
import type { AdminDoctorListQuery, RejectDoctorInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AdminDoctorsService } from './admin-doctors.service';

@Controller('admin/doctors')
@UseGuards(RolesGuard)
@Roles('ADMIN')
export class AdminDoctorsController {
  constructor(private readonly svc: AdminDoctorsService) {}

  @Get()
  list(@Query(new ZodValidationPipe(adminDoctorListQuerySchema)) query: AdminDoctorListQuery) {
    return this.svc.list(query);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }

  @Post(':id/review')
  @HttpCode(200)
  review(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() admin: AuthUser, @Req() req: AuthedRequest) {
    return this.svc.transition(id, 'UNDER_REVIEW', admin, req.ip);
  }

  @Post(':id/approve')
  @HttpCode(200)
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() admin: AuthUser, @Req() req: AuthedRequest) {
    return this.svc.transition(id, 'APPROVED', admin, req.ip);
  }

  @Post(':id/reject')
  @HttpCode(200)
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(rejectDoctorSchema)) body: RejectDoctorInput,
    @CurrentUser() admin: AuthUser,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.transition(id, 'REJECTED', admin, req.ip, body.note);
  }

  @Post(':id/suspend')
  @HttpCode(200)
  suspend(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() admin: AuthUser, @Req() req: AuthedRequest) {
    return this.svc.setAccountStatus(id, 'SUSPENDED', admin, req.ip);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  reactivate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() admin: AuthUser, @Req() req: AuthedRequest) {
    return this.svc.setAccountStatus(id, 'ACTIVE', admin, req.ip);
  }
}