import { ForbiddenException, Injectable } from '@nestjs/common';
import type { AnalyticsQuery } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

// FR-36/37 + BR-07: admins get NUMBERS, never clinical content. Every value returned here is a
// count, a sum, an average or a timestamp. No names, phones, diagnoses, notes, images or scripts.
// Status breakdowns come from groupBy so unknown enum members still surface correctly.
const CAPTURED = ['SUCCESSFUL', 'PARTIALLY_REFUNDED', 'REFUNDED'];

@Injectable()
export class AdminAnalyticsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async overview(actor: AuthUser, q: AnalyticsQuery, ip?: string) {
    if (actor.role !== 'ADMIN') {
      throw new ForbiddenException({ code: 'FORBIDDEN_ROLE', message: 'Analytics is admin only' });
    }
    const now = new Date();
    const from = new Date(now.getTime() - q.days * 86_400_000);
    const win = { gte: from, lte: now };

    const [uRows, dRows, aRows, accepting, completedAll, completedWin, createdWin, pRows, refundFlags, money, reviews] =
      await Promise.all([
        this.prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
        this.prisma.doctorProfile.groupBy({ by: ['verificationStatus'], _count: { _all: true } }),
        this.prisma.appointment.groupBy({ by: ['status'], _count: { _all: true } }),
        this.prisma.doctorProfile.count({ where: { verificationStatus: 'APPROVED', isAccepting: true } }),
        this.prisma.consultation.count({ where: { completedAt: { not: null } } }),
        this.prisma.consultation.count({ where: { completedAt: win } }),
        this.prisma.appointment.count({ where: { createdAt: win } }),
        this.prisma.payment.groupBy({ by: ['status'], where: { createdAt: win }, _count: { _all: true } }),
        this.prisma.payment.count({ where: { requiresRefund: true } }),
        // Revenue is recognised at capture, so window on capturedAt (excludes nulls by construction).
        this.prisma.payment.aggregate({
          where: { status: { in: CAPTURED as never[] }, capturedAt: win },
          _sum: { amountPaise: true, refundedPaise: true },
          _count: { _all: true },
        }),
        this.prisma.review.aggregate({ _avg: { rating: true }, _count: { _all: true } }),
      ]);

    const users: Record<string, number> = {};
    let userTotal = 0;
    for (const r of uRows) { users[r.role] = r._count._all; userTotal += r._count._all; }
    const doctors: Record<string, number> = {};
    for (const r of dRows) doctors[r.verificationStatus] = r._count._all;
    const appointments: Record<string, number> = {};
    let apptTotal = 0;
    for (const r of aRows) { appointments[r.status] = r._count._all; apptTotal += r._count._all; }
    const paymentsByStatus: Record<string, number> = {};
    for (const r of pRows) paymentsByStatus[r.status] = r._count._all;

    const gross = money._sum.amountPaise ?? 0;
    const refunded = money._sum.refundedPaise ?? 0;

    const out = {
      generatedAt: now.toISOString(),
      totals: {
        users: { byRole: users, total: userTotal },
        doctors: { byVerificationStatus: doctors, approvedAndAccepting: accepting },
        appointments: { byStatus: appointments, total: apptTotal },
        consultations: { completed: completedAll },
        reviews: { count: reviews._count._all, ratingAvg: reviews._avg.rating === null ? null : Math.round(reviews._avg.rating * 100) / 100 },
        payments: { requiresRefund: refundFlags },
      },
      window: {
        days: q.days, from: from.toISOString(), to: now.toISOString(),
        appointmentsCreated: createdWin,
        consultationsCompleted: completedWin,
        paymentsByStatus,
        revenue: {
          capturedPayments: money._count._all,
          grossPaise: gross,
          refundedPaise: refunded,
          netPaise: gross - refunded,
          currency: 'INR',
        },
      },
    };

    await this.audit.log({
      actorId: actor.id, actorRole: 'ADMIN', action: 'admin.analytics_read', resourceType: 'analytics',
      ip, metadata: { days: q.days },
    });
    return out;
  }
}