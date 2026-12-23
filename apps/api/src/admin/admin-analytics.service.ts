import { ForbiddenException, Injectable } from '@nestjs/common';
import type { AnalyticsQuery, AnalyticsTrendQuery, TopDoctorsQuery } from '@derma/contracts';
import type { PaymentStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

// FR-36/37 + BR-07: admins get NUMBERS, never clinical content. Every value returned here is a
// count, a sum, an average or a timestamp. No names, phones, diagnoses, notes, images or scripts.
// Status breakdowns come from groupBy so unknown enum members still surface correctly.
const CAPTURED = ['SUCCESSFUL', 'PARTIALLY_REFUNDED', 'REFUNDED'];
// ---- P13 bucket helpers (UTC, pure; IST alignment deferred until src/common/time.ts is measured) ----
const pad2 = (n: number) => (n < 10 ? '0' + n : String(n));
const ymd = (d: Date) => d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const addDays = (d: Date, n: number) => { const x = new Date(d.getTime()); x.setUTCDate(x.getUTCDate() + n); return x; };
const weekStartDate = (d: Date) => { const s = startOfUtcDay(d); return addDays(s, -((s.getUTCDay() + 6) % 7)); }; // Monday
const keyFor = (d: Date, bucket: 'day' | 'week') => (bucket === 'week' ? 'week:' + ymd(weekStartDate(d)) : ymd(d));
const CAPTURED_STATUSES: PaymentStatus[] = ['SUCCESSFUL', 'REFUNDED', 'PARTIALLY_REFUNDED'];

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

  async trend(actor: AuthUser, q: AnalyticsTrendQuery, ip?: string) {
    if (actor.role !== 'ADMIN') {
      throw new ForbiddenException({ code: 'FORBIDDEN_ROLE', message: 'Analytics is admin only' });
    }
    const now = new Date();
    const from = new Date(now.getTime() - q.days * 86_400_000);
    const win = { gte: from, lte: now };

    // Scalar-only reads: we never select a clinical/identity column, so BR-07 holds by construction.
    const [appts, consults, pays] = await Promise.all([
      this.prisma.appointment.findMany({ where: { createdAt: win }, select: { createdAt: true } }),
      this.prisma.consultation.findMany({ where: { completedAt: win }, select: { completedAt: true } }),
      this.prisma.payment.findMany({
        where: { status: { in: CAPTURED_STATUSES }, capturedAt: win },
        select: { capturedAt: true, amountPaise: true, refundedPaise: true },
      }),
    ]);

    const acc = new Map<string, { appointmentsCreated: number; consultationsCompleted: number; revenueNetPaise: number }>();
    const bump = (k: string, f: 'appointmentsCreated' | 'consultationsCompleted' | 'revenueNetPaise', v: number) => {
      let b = acc.get(k);
      if (!b) { b = { appointmentsCreated: 0, consultationsCompleted: 0, revenueNetPaise: 0 }; acc.set(k, b); }
      b[f] += v;
    };
    for (const a of appts) bump(keyFor(a.createdAt, q.bucket), 'appointmentsCreated', 1);
    for (const x of consults) if (x.completedAt) bump(keyFor(x.completedAt, q.bucket), 'consultationsCompleted', 1);
    for (const p of pays) if (p.capturedAt) bump(keyFor(p.capturedAt, q.bucket), 'revenueNetPaise', p.amountPaise - p.refundedPaise);

    // Gap-fill so quiet periods are zeros on the axis, not vanished points.
    const keys: string[] = [];
    if (q.bucket === 'week') { let cur = weekStartDate(from); while (cur <= now) { keys.push('week:' + ymd(cur)); cur = addDays(cur, 7); } }
    else { let cur = startOfUtcDay(from); while (cur <= now) { keys.push(ymd(cur)); cur = addDays(cur, 1); } }
    const points = keys.map((k) => {
      const b = acc.get(k) ?? { appointmentsCreated: 0, consultationsCompleted: 0, revenueNetPaise: 0 };
      return { bucket: k, appointmentsCreated: b.appointmentsCreated, consultationsCompleted: b.consultationsCompleted, revenueNetPaise: b.revenueNetPaise };
    });

    const out = {
      window: { days: q.days, bucket: q.bucket, from: from.toISOString(), to: now.toISOString(), currency: 'INR' },
      points,
    };
    await this.audit.log({
      actorId: actor.id, actorRole: 'ADMIN', action: 'admin.analytics_trend_read', resourceType: 'analytics',
      ip, metadata: { days: q.days, bucket: q.bucket },
    });
    return out;
  }

  async topDoctors(actor: AuthUser, q: TopDoctorsQuery, ip?: string) {
    if (actor.role !== 'ADMIN') {
      throw new ForbiddenException({ code: 'FORBIDDEN_ROLE', message: 'Analytics is admin only' });
    }
    const now = new Date();
    const from = new Date(now.getTime() - q.days * 86_400_000);
    const win = { gte: from, lte: now };

    // ratingAvg is a lifetime denormalized stat (FR-29 trigger); for the rating board we read it
    // directly - same primitive as public discovery sort=rating - and exclude unrated (NULL) doctors,
    // since Postgres orders NULL first on DESC. days does NOT window the rating; it windows the
    // companion consultation/revenue counts below.
    const docs = await this.prisma.doctorProfile.findMany({
      where: q.sortBy === 'rating' ? { verificationStatus: 'APPROVED', ratingAvg: { not: null } } : { verificationStatus: 'APPROVED' },
      select: { userId: true, name: true, specialization: true, ratingAvg: true, ratingCount: true },
      orderBy: q.sortBy === 'rating' ? [{ ratingAvg: 'desc' }, { ratingCount: 'desc' }, { name: 'asc' }] : [{ name: 'asc' }],
    });
    const ids = docs.map((d) => d.userId);

    const [consults, pays] = await Promise.all([
      this.prisma.consultation.groupBy({ by: ['doctorId'], where: { doctorId: { in: ids }, completedAt: win }, _count: { _all: true } }),
      this.prisma.payment.findMany({
        where: { status: { in: CAPTURED_STATUSES }, capturedAt: win, appointment: { doctorId: { in: ids } } },
        select: { amountPaise: true, refundedPaise: true, appointmentId: true },
      }),
    ]);
    const consultByDoc = new Map<string, number>();
    for (const g of consults) consultByDoc.set(g.doctorId, g._count._all);
    const appts = await this.prisma.appointment.findMany({ where: { doctorId: { in: ids } }, select: { id: true, doctorId: true } });
      const apptDoctor = new Map(appts.map((a) => [a.id, a.doctorId] as const));
      const revByDoc = new Map<string, number>();
    for (const p of pays) { const did = apptDoctor.get(p.appointmentId); if (!did) continue; revByDoc.set(did, (revByDoc.get(did) ?? 0) + (p.amountPaise - p.refundedPaise)); }

    const items = docs.map((d) => {
      const consultationsCompleted = consultByDoc.get(d.userId) ?? 0;
      const revenueNetPaise = revByDoc.get(d.userId) ?? 0;
      const value = q.sortBy === 'consultations' ? consultationsCompleted : q.sortBy === 'revenue' ? revenueNetPaise : (d.ratingAvg ?? 0);
      return { doctorId: d.userId, name: d.name, specialization: d.specialization, value, consultationsCompleted, ratingAvg: d.ratingAvg, ratingCount: d.ratingCount, revenueNetPaise };
    });
    items.sort((a, b) => (b.value - a.value) || a.doctorId.localeCompare(b.doctorId)); // deterministic: metric desc, name asc tiebreak

    const out = {
      window: { days: q.days, from: from.toISOString(), to: now.toISOString(), sortBy: q.sortBy, limit: q.limit, currency: 'INR' },
      items: items.slice(0, q.limit),
    };
    await this.audit.log({
      actorId: actor.id, actorRole: 'ADMIN', action: 'admin.analytics_leaderboard_read', resourceType: 'analytics',
      ip, metadata: { days: q.days, sortBy: q.sortBy, limit: q.limit },
    });
    return out;
  }
}