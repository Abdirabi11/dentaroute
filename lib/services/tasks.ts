import type { Prisma, Task, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recomputeNextActionDueAt } from "@/lib/services/sla";
import { getClinicTodayBoundaries } from "@/lib/datetime";
import type { CreateTaskInput } from "@/lib/validation/crm";

const TASK_WITH_ASSIGNEE_INCLUDE = {
  assignedTo: { select: { id: true, name: true, email: true } },
} as const;

export type TaskWithAssignee = Prisma.TaskGetPayload<{ include: typeof TASK_WITH_ASSIGNEE_INCLUDE }>;

/** Phase 2 Task 16 — the Global Tasks page's own list row: same
 * `assignedTo` as `TaskWithAssignee` above, plus the originating Lead (so
 * `TasksListTable.tsx` can link to it) — `null` for a leadless task, which
 * the global list (unlike the Needs Attention dashboard's two task
 * buckets) does include. */
const TASK_LIST_INCLUDE = {
  ...TASK_WITH_ASSIGNEE_INCLUDE,
  lead: { select: { id: true, fullName: true, phoneRaw: true } },
} as const;

export type TaskListRow = Prisma.TaskGetPayload<{ include: typeof TASK_LIST_INCLUDE }>;

/**
 * Creates a follow-up Task. Ownership-checked the same way every other
 * clinic-scoped mutation in this app is (fetch-then-compare `clinicId`,
 * mirroring `assertCanAccessPlan`) — both for the optional `leadId` and the
 * optional `assignedToId`, since either could otherwise let a caller
 * attach a task to, or assign it to, a row outside their own clinic.
 *
 * Always runs in a `$transaction`, even though it's only strictly required
 * when `leadId` is present (Task creation itself, the Lead's own
 * `lastActivityAt`/`touchCount` bump, and the `TASK_CREATED` `Activity` all
 * need to land together or not at all) — a single transaction covering
 * both branches is simpler than duplicating the create call, and costs
 * nothing extra for the leadless path.
 */
export async function createTask(clinicId: string, actorId: string, input: CreateTaskInput): Promise<Task> {
  return prisma.$transaction((tx) => createTaskInTx(tx, clinicId, actorId, input));
}

/** `createTask`'s body, for callers that must create the task inside a
 * transaction of their own (e.g. the owner's "Ask Agent", lib/services/audit.ts). */
export async function createTaskInTx(tx: Prisma.TransactionClient, clinicId: string, actorId: string, input: CreateTaskInput): Promise<Task> {
  if (input.leadId) {
    const lead = await tx.lead.findUnique({ where: { id: input.leadId }, select: { clinicId: true } });
    if (!lead || lead.clinicId !== clinicId) throw new Error("Lead not found");
  }
  if (input.assignedToId) {
    const assignee = await tx.user.findUnique({ where: { id: input.assignedToId }, select: { clinicId: true } });
    if (!assignee || assignee.clinicId !== clinicId) throw new Error("Assigned user not found");
  }

  const task = await tx.task.create({
    data: {
      clinicId,
      leadId: input.leadId,
      title: input.title,
      description: input.description,
      type: input.type,
      dueAt: input.dueAt,
      assignedToId: input.assignedToId,
      createdById: actorId,
    },
  });

  if (input.leadId) {
    await tx.lead.update({
      where: { id: input.leadId },
      data: { lastActivityAt: new Date(), touchCount: { increment: 1 } },
    });

    await tx.activity.create({
      data: {
        clinicId,
        leadId: input.leadId,
        userId: actorId,
        type: "TASK_CREATED",
        meta: { taskId: task.id, title: task.title },
      },
    });
    await recomputeNextActionDueAt(tx, input.leadId);
  }

  return task;
}

/** Which `Activity` a status transition logs — `null` means "no activity,
 * no Lead touch" (reopening a task back to `OPEN` isn't a real contact
 * event, same reasoning `updateLeadInfo` already applies to a plain field
 * edit — see that function's own note in lib/services/leads.ts). Only a
 * genuine outcome (completing or cancelling) counts as a touch. */
const ACTIVITY_TYPE_BY_STATUS: Record<TaskStatus, "TASK_COMPLETED" | "TASK_CANCELLED" | null> = {
  OPEN: null,
  DONE: "TASK_COMPLETED",
  CANCELLED: "TASK_CANCELLED",
};

/**
 * Updates a Task's status — sets `completedAt` when moving to `DONE` (and
 * leaves it alone otherwise; a task cancelled or reopened keeps whatever
 * `completedAt` it already had, since nothing un-sets it — there's no
 * "un-complete" feature, only a fresh completion overwriting a stale one).
 * When the task belongs to a Lead and the new status is a genuine outcome
 * (`DONE`/`CANCELLED`), bumps that Lead's `lastActivityAt`/`touchCount` and
 * logs the matching `Activity`, all in one transaction.
 */
export async function updateTaskStatus(clinicId: string, actorId: string, taskId: string, status: TaskStatus): Promise<Task> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.task.findUnique({ where: { id: taskId } });
    if (!existing || existing.clinicId !== clinicId) throw new Error("Task not found");

    const task = await tx.task.update({
      where: { id: taskId },
      data: {
        status,
        completedAt: status === "DONE" ? new Date() : existing.completedAt,
      },
    });

    const activityType = ACTIVITY_TYPE_BY_STATUS[status];
    if (existing.leadId && activityType) {
      await tx.lead.update({
        where: { id: existing.leadId },
        data: { lastActivityAt: new Date(), touchCount: { increment: 1 } },
      });

      await tx.activity.create({
        data: {
          clinicId,
          leadId: existing.leadId,
          userId: actorId,
          type: activityType,
          meta: { taskId, title: existing.title },
        },
      });
    }
    if (existing.leadId) await recomputeNextActionDueAt(tx, existing.leadId);

    return task;
  });
}

/** Every open-or-resolved task for one Lead, not just `OPEN` ones — the Tasks
 * tab shows the whole history, same "don't hide completed work" convention
 * `LeadActivityTab`'s timeline already follows. `deletedAt: null` excludes a
 * soft-deleted task (no delete feature exists yet, but the column is there
 * per plan-phase2.md §2.1 — this read already respects it regardless). */
export function getLeadTasks(clinicId: string, leadId: string): Promise<TaskWithAssignee[]> {
  return prisma.task.findMany({
    where: { clinicId, leadId, deletedAt: null },
    include: TASK_WITH_ASSIGNEE_INCLUDE,
    orderBy: { dueAt: "asc" },
  });
}

/* -------------------------------------------------------------------------
 * Phase 2 Task 16 — the Global Tasks page.
 * ---------------------------------------------------------------------- */

export interface TaskFilters {
  status?: TaskStatus;
  /** Filters by `dueAt`. */
  dateRange?: { from?: Date; to?: Date };
  agentId?: string;
  /** Mirrors `needsAttention`'s own `tasksDueToday`/`tasksOverdue`
   * buckets exactly — both force `status: "OPEN"`, same as those buckets'
   * own `where` clauses, so a dashboard "View All" link reproduces the
   * *entire* matching set rather than an approximation, matching
   * `LeadFilters`'s own `neverContacted`/`goingCold`/`awaitingDecision`
   * precedent. */
  dueToday?: boolean;
  overdue?: boolean;
}

export interface ListTasksScope {
  userId: string;
  /** Whether this caller can see every clinic member's tasks, not just
   * their own — computed by the caller (app/actions/tasks.ts) from the
   * same `viewAllLeads`/ADMIN flag `listLeads`'s own scope already uses
   * (plan-phase2.md §6.5: "reuses the existing flag rather than
   * inventing `viewAllTasks`"), never taken on faith from a client value. */
  viewAll: boolean;
}

export interface ListTasksParams {
  page: number;
  perPage: number;
  filters?: TaskFilters;
  scope: ListTasksScope;
}

export interface ListTasksResult {
  rows: TaskListRow[];
  total: number;
}

/**
 * Server-side filtered, paginated task list — the Global Tasks page's own
 * `/tasks?view=all` (or `mine`) tab. `scope` is authoritative the same way
 * `listLeads`'s is: when `viewAll` is false, `assignedToId` is forced to
 * `scope.userId` and `filters.agentId` is ignored outright, never the
 * reverse. `clinicTimezone` is only consulted for `filters.dueToday`'s day
 * boundary — see `getClinicTodayBoundaries`.
 */
export async function listTasks(clinicId: string, params: ListTasksParams, clinicTimezone: string): Promise<ListTasksResult> {
  const { page, perPage, scope } = params;
  const filters = params.filters ?? {};
  const now = new Date();

  const where: Prisma.TaskWhereInput = { clinicId, deletedAt: null };

  if (!scope.viewAll) {
    where.assignedToId = scope.userId;
  } else if (filters.agentId) {
    where.assignedToId = filters.agentId;
  }

  if (filters.status) where.status = filters.status;

  if (filters.dateRange?.from || filters.dateRange?.to) {
    where.dueAt = {
      ...(filters.dateRange.from ? { gte: filters.dateRange.from } : {}),
      ...(filters.dateRange.to ? { lte: filters.dateRange.to } : {}),
    };
  }

  // Both override any `status`/`dateRange` filter set above — matches the
  // dashboard buckets they reproduce exactly (both are hardcoded to
  // `status: "OPEN"` with their own specific `dueAt` window), same "last
  // filter wins, callers don't combine conflicting ones" convention
  // `listLeads` already relies on for its own dashboard-linked booleans.
  if (filters.dueToday) {
    const { start, end } = getClinicTodayBoundaries(clinicTimezone, now);
    where.status = "OPEN";
    where.dueAt = { gte: start, lt: end };
  }
  if (filters.overdue) {
    where.status = "OPEN";
    where.dueAt = { lt: now };
  }

  const [rows, total] = await Promise.all([
    prisma.task.findMany({
      where,
      include: TASK_LIST_INCLUDE,
      orderBy: { dueAt: "asc" },
      skip: (page - 1) * perPage,
      take: perPage,
    }),
    prisma.task.count({ where }),
  ]);

  return { rows, total };
}
