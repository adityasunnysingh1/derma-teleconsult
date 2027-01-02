import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { InviteService } from './invite.service';
import { InviteAdminController, AdminRosterController, InviteRedeemController } from './invite.controller';

@Module({ imports: [PrismaModule], providers: [InviteService], controllers: [InviteAdminController, AdminRosterController, InviteRedeemController] })
export class AdminInvitesModule {}