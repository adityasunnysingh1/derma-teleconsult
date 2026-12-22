import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { createReviewSchema, reviewListQuerySchema } from '@derma/contracts';
import type { CreateReviewInput, ReviewListQuery } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser, Public } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ReviewsService } from './reviews.service';

@Controller()
@UseGuards(RolesGuard)
export class ReviewsController {
  constructor(private readonly svc: ReviewsService) {}

  @Roles('PATIENT')
  @Post('consultations/:id/review')
  @HttpCode(201)
  create(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(createReviewSchema)) b: CreateReviewInput, @Req() r: AuthedRequest) {
    return this.svc.create(u, id, b, r.ip);
  }

  @Get('consultations/:id/review')
  forConsultation(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.forConsultation(u, id);
  }

  @Roles('PATIENT')
  @Get('reviews/me')
  mine(@CurrentUser() u: AuthUser, @Query(new ZodValidationPipe(reviewListQuerySchema)) q: ReviewListQuery) {
    return this.svc.mine(u, q);
  }

  // FR-29: public rating aggregate + comments. No patient identity is serialized.
  @Public()
  @Get('doctors/:id/reviews')
  forDoctor(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodValidationPipe(reviewListQuerySchema)) q: ReviewListQuery) {
    return this.svc.forDoctor(id, q);
  }
}