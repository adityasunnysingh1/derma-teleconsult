import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  assessmentCreateSchema,
  assessmentListQuerySchema,
  assessmentUpdateSchema,
} from '@derma/contracts';
import type { AssessmentCreateInput, AssessmentListQuery, AssessmentUpdateInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser, Public } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AssessmentsService } from './assessments.service';

@Controller('assessments')
@UseGuards(RolesGuard)
export class AssessmentsController {
  constructor(private readonly svc: AssessmentsService) {}

  // Static, PHI-free content: declared before ':id' so it is not captured as an id.
  @Public()
  @Get('questionnaire')
  questionnaire(@Query('concerns') concerns?: string) {
    return this.svc.questionnaire(concerns);
  }

  @Public()
  @Get('guidelines')
  guidelines() {
    return this.svc.guidelines();
  }

  @Roles('PATIENT')
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(assessmentCreateSchema)) body: AssessmentCreateInput,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.create(user.id, body, req.ip);
  }

  @Roles('PATIENT')
  @Get()
  list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(assessmentListQuerySchema)) query: AssessmentListQuery) {
    return this.svc.list(user.id, query);
  }

  // Any authenticated role reaches the service; MedicalAccessService decides (BR-02).
  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.svc.get(user, id, req.ip);
  }

  @Roles('PATIENT')
  @Patch(':id')
  @HttpCode(200)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(assessmentUpdateSchema)) body: AssessmentUpdateInput,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.update(user.id, id, body, req.ip);
  }

  @Roles('PATIENT')
  @Post(':id/submit')
  @HttpCode(200)
  submit(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.svc.submit(user.id, id, req.ip);
  }
}