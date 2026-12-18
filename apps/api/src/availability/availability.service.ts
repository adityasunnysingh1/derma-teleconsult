import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  AvailabilityExceptionInput,
  AvailabilityRuleInput,
  ConsultationModeValue,
  FeesInput,
  SlotsQuery,
} from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import {
  DEFAULT_TIMEZONE,
  istDateStr,
  istDayOfWeek,
  istDayStartUtc,
  istInstant,
  istTodayStr,
  utcDateOnly,
} from '../common/time';
import { DoctorsService } from '../doctors/doctors.service';
import { PrismaService } from '../prisma/prisma.service';

interface Interval {
  start: number;
  end: number;
}
// JSON columns store minute-windows in the API shape; convert to Interval for math.
interface MinuteWindow {
  startMinute: number;
  endMinute: number;
}
const DAY_MS = 86_400_000;
const toInterval = (w: MinuteWindow): Interval => ({ start: w.startMinute, end: w.endMinute });

function subtractIntervals(base: Interval, busy: Interval[]): Interval[] {
  let free: Interval[] = [base];
  for (const b of busy) {
    const next: Interval[] = [];
    for (const f of free) {
      if (b.end <= f.start || b.start >= f.end) {
        next.push(f);
        continue;
      }
      if (b.start > f.start) next.push({ start: f.start, end: b.start });
      if (b.end < f.end) next.push({ start: b.end, end: f.end });
    }
    free = next;
  }
  return free;
}

@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly doctors: DoctorsService,
  ) {}

  listRules(doctorId: string) {
    return this.prisma.availabilityRule.findMany({
      where: { doctorId },
      orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }],
    });
  }

  async createRule(doctorId: string, input: AvailabilityRuleInput, ip?: string) {
    const count = await this.prisma.availabilityRule.count({ where: { doctorId } });
    if (count >= 50) {
      throw new BadRequestException({ code: 'RULE_LIMIT', message: 'Too many availability rules' });
    }
    const sameDay = await this.prisma.availabilityRule.findMany({
      where: { doctorId, dayOfWeek: input.dayOfWeek },
    });
    for (const r of sameDay) {
      if (input.startMinute < r.endMinute && r.startMinute < input.endMinute) {
        throw new BadRequestException({ code: 'RULE_OVERLAP', message: 'Overlaps an existing rule on the same day' });
      }
    }
    const rule = await this.prisma.availabilityRule.create({
      data: {
        doctorId,
        dayOfWeek: input.dayOfWeek,
        startMinute: input.startMinute,
        endMinute: input.endMinute,
        slotMinutes: input.slotMinutes,
        breaks: input.breaks as Prisma.InputJsonValue,
      },
    });
    await this.audit.log({
      actorId: doctorId,
      actorRole: 'DOCTOR',
      action: 'availability.rule_created',
      resourceType: 'availability',
      resourceId: rule.id,
      subjectUserId: doctorId,
      ip,
    });
    return rule;
  }

  async deleteRule(doctorId: string, ruleId: string, ip?: string) {
    const rule = await this.prisma.availabilityRule.findUnique({ where: { id: ruleId } });
    if (!rule || rule.doctorId !== doctorId) {
      throw new NotFoundException({ code: 'RULE_NOT_FOUND', message: 'Rule not found' });
    }
    await this.prisma.availabilityRule.delete({ where: { id: ruleId } });
    await this.audit.log({
      actorId: doctorId,
      actorRole: 'DOCTOR',
      action: 'availability.rule_deleted',
      resourceType: 'availability',
      resourceId: ruleId,
      subjectUserId: doctorId,
      ip,
    });
    return { success: true };
  }

  listExceptions(doctorId: string) {
    return this.prisma.availabilityException.findMany({ where: { doctorId }, orderBy: { date: 'asc' } });
  }

  async setException(doctorId: string, input: AvailabilityExceptionInput, ip?: string) {
    if (input.date < istTodayStr()) {
      throw new BadRequestException({ code: 'PAST_DATE', message: 'Cannot set exceptions for past dates' });
    }
    const date = utcDateOnly(input.date);
    const windows = input.windows === undefined ? Prisma.JsonNull : (input.windows as Prisma.InputJsonValue);
    const ex = await this.prisma.availabilityException.upsert({
      where: { doctorId_date: { doctorId, date } },
      create: { doctorId, date, kind: input.kind, windows, note: input.note ?? null },
      update: { kind: input.kind, windows, note: input.note ?? null },
    });
    await this.audit.log({
      actorId: doctorId,
      actorRole: 'DOCTOR',
      action: 'availability.exception_set',
      resourceType: 'availability',
      resourceId: ex.id,
      subjectUserId: doctorId,
      ip,
      metadata: { date: input.date, kind: input.kind },
    });
    return ex;
  }

  async deleteException(doctorId: string, exceptionId: string, ip?: string) {
    const ex = await this.prisma.availabilityException.findUnique({ where: { id: exceptionId } });
    if (!ex || ex.doctorId !== doctorId) {
      throw new NotFoundException({ code: 'EXCEPTION_NOT_FOUND', message: 'Exception not found' });
    }
    await this.prisma.availabilityException.delete({ where: { id: exceptionId } });
    await this.audit.log({
      actorId: doctorId,
      actorRole: 'DOCTOR',
      action: 'availability.exception_deleted',
      resourceType: 'availability',
      resourceId: exceptionId,
      subjectUserId: doctorId,
      ip,
    });
    return { success: true };
  }

  getFees(doctorId: string) {
    return this.prisma.doctorFee.findMany({ where: { doctorId }, orderBy: { mode: 'asc' } });
  }

  async setFees(doctorId: string, input: FeesInput, ip?: string) {
    await this.doctors.assertCanPractice(doctorId);
    const results = [];
    for (const f of input.fees) {
      results.push(
        await this.prisma.doctorFee.upsert({
          where: { doctorId_mode: { doctorId, mode: f.mode } },
          create: { doctorId, mode: f.mode, amountPaise: f.amountPaise },
          update: { amountPaise: f.amountPaise },
        }),
      );
    }
    await this.audit.log({
      actorId: doctorId,
      actorRole: 'DOCTOR',
      action: 'fees.updated',
      resourceType: 'fees',
      subjectUserId: doctorId,
      ip,
      metadata: { fees: input.fees },
    });
    return results;
  }

  async getSlots(doctorId: string, query: SlotsQuery) {
    const doctor = await this.prisma.doctorProfile.findUnique({
      where: { userId: doctorId },
      include: { user: true },
    });
    if (!doctor) throw new NotFoundException({ code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found' });

    const today = istTodayStr();
    const from = query.date ?? query.from ?? today;
    const to = query.date ?? query.to ?? from;
    if (from < today) throw new BadRequestException({ code: 'PAST_DATE', message: 'Cannot query past dates' });
    if (to < from) throw new BadRequestException({ code: 'BAD_RANGE', message: 'to must be >= from' });
    const rangeStart = istDayStartUtc(from);
    const spanDays = Math.round((istDayStartUtc(to).getTime() - rangeStart.getTime()) / DAY_MS) + 1;
    if (spanDays > 31) throw new BadRequestException({ code: 'RANGE_TOO_LARGE', message: 'Max 31 days' });

    if (doctor.verificationStatus !== 'APPROVED' || doctor.user.status !== 'ACTIVE') {
      return { doctorId, timezone: DEFAULT_TIMEZONE, days: [] };
    }

    const rules = await this.prisma.availabilityRule.findMany({ where: { doctorId } });
    const rangeEnd = new Date(rangeStart.getTime() + spanDays * DAY_MS);
    const exceptions = await this.prisma.availabilityException.findMany({
      where: { doctorId, date: { gte: utcDateOnly(from), lte: utcDateOnly(to) } },
    });
    const appointments = await this.prisma.appointment.findMany({
      where: {
        doctorId,
        status: { in: ['HELD', 'BOOKED', 'ACCEPTED', 'SCHEDULED', 'IN_PROGRESS'] },
        startsAt: { lt: rangeEnd },
        endsAt: { gt: rangeStart },
      },
      select: { startsAt: true, endsAt: true },
    });

    const now = Date.now();
    const days = [];
    for (let i = 0; i < spanDays; i++) {
      const date = istDateStr(new Date(rangeStart.getTime() + i * DAY_MS));
      const dow = istDayOfWeek(date);
      const dayExceptions = exceptions.filter((e) => e.date.toISOString().slice(0, 10) === date);
      const holiday = dayExceptions.some((e) => e.kind === 'HOLIDAY');
      const dayRules = rules.filter((r) => r.dayOfWeek === dow);
      const slotMinutes = dayRules[0]?.slotMinutes ?? 30;
      const slots: Array<{ startsAt: string; endsAt: string; available: boolean }> = [];

      if (!holiday) {
        // FIX: JSON breaks/windows use {startMinute,endMinute}; convert to {start,end}.
        const busy: Interval[] = [];
        for (const r of dayRules) {
          const breaks = (r.breaks as unknown as MinuteWindow[] | null) ?? [];
          busy.push(...breaks.map(toInterval));
        }
        const customWindows = dayExceptions
          .filter((e) => e.kind === 'CUSTOM_HOURS')
          .flatMap((e) => (e.windows as unknown as MinuteWindow[] | null) ?? []);
        const windows: Array<Interval & { step: number }> =
          customWindows.length > 0
            ? customWindows.map((w) => ({ ...toInterval(w), step: slotMinutes }))
            : dayRules.map((r) => ({ start: r.startMinute, end: r.endMinute, step: r.slotMinutes }));

        const starts = new Set<number>();
        for (const w of windows) {
          const free = subtractIntervals({ start: w.start, end: w.end }, busy);
          for (const f of free) {
            for (let m = f.start; m + w.step <= f.end; m += w.step) starts.add(m);
          }
        }
        for (const m of [...starts].sort((a, b) => a - b)) {
          const s = istInstant(date, m);
          const e = new Date(s.getTime() + slotMinutes * 60_000);
          if (s.getTime() <= now) continue;
          const overlaps = appointments.some((a) => a.startsAt < e && a.endsAt > s);
          slots.push({ startsAt: s.toISOString(), endsAt: e.toISOString(), available: !overlaps });
        }
      }
      days.push({ date, slotMinutes, slots });
    }
    return { doctorId, timezone: DEFAULT_TIMEZONE, days };
  }

  async catalog(mode?: ConsultationModeValue) {
    const doctors = await this.prisma.doctorProfile.findMany({
      where: { verificationStatus: 'APPROVED', user: { status: 'ACTIVE' } },
      include: { fees: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const items = doctors
      .map((d) => ({
        id: d.userId,
        name: d.name,
        qualifications: d.qualifications,
        specialization: d.specialization,
        experienceYears: d.experienceYears,
        languages: d.languages,
        isAccepting: d.isAccepting,
        fees: d.fees.map((f) => ({ mode: f.mode, amountPaise: f.amountPaise })),
      }))
      .filter((d) => (mode ? d.fees.some((f) => f.mode === mode) : true));
    return { items, total: items.length };
  }
}