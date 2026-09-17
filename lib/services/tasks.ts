import type { Prisma, Task, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { CreateTaskInput } from "@/lib/validation/crm";

const TASK_WITH_ASSIGNEE_INCLUDE = {
  assignedTo: { select: { id: true, name: true, email: true } },
} as const;

export type TaskWithAssignee = Prisma.TaskGetPayload<{ include: typeof TASK_WITH_ASSIGNEE_INCLUDE }>;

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
  return prisma.$transaction(async (tx) => {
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
    }

    return task;
  });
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
