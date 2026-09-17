"use server";

import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { createTaskSchema, listTasksSearchParamsSchema, updateTaskStatusSchema } from "@/lib/validation/crm";
import { getClinicTimezone as getClinicTimezoneService } from "@/app/actions/leads";
import {
  createTask as createTaskService,
  getLeadTasks as getLeadTasksService,
  listTasks as listTasksService,
  updateTaskStatus as updateTaskStatusService,
  type TaskListRow,
  type TaskWithAssignee,
} from "@/lib/services/tasks";

/** ISO-string DTO — same "never a raw Date across a Server Action"
 * discipline as every other DTO in app/actions/leads.ts. */
export interface TaskDto {
  id: string;
  title: string;
  description: string | null;
  type: string;
  status: string;
  dueAt: string;
  completedAt: string | null;
  createdAt: string;
  assignedTo: { id: string; name: string | null; email: string | null } | null;
}

function toTaskDto(task: TaskWithAssignee): TaskDto {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    type: task.type,
    status: task.status,
    dueAt: task.dueAt.toISOString(),
    completedAt: task.completedAt ? task.completedAt.toISOString() : null,
    createdAt: task.createdAt.toISOString(),
    assignedTo: task.assignedTo ? { id: task.assignedTo.id, name: task.assignedTo.name, email: task.assignedTo.email } : null,
  };
}

export const createTask = createSafeAction(createTaskSchema, requireSessionUser, async (input, user) => {
  const task = await createTaskService(user.clinicId, user.id, input);
  if (input.leadId) revalidatePath(`/leads/${input.leadId}`);
  return { id: task.id };
});

export const updateTaskStatus = createSafeAction(updateTaskStatusSchema, requireSessionUser, async ({ id, status }, user) => {
  const task = await updateTaskStatusService(user.clinicId, user.id, id, status);
  if (task.leadId) revalidatePath(`/leads/${task.leadId}`);
  // Marking a task done/cancelled can happen from the Global Tasks page's
  // own inline button too, not just the Lead Tasks tab — revalidated
  // unconditionally since there's no cheap way to know from here which
  // page the caller is actually looking at.
  revalidatePath("/tasks");
  return { id: task.id };
});

/** Not `createSafeAction`-wrapped — same reasoning as `getLeadById`/
 * `findPatientMatches`: a plain read triggered by the page loading, not a
 * form submission with field-level errors to report. */
export async function getLeadTasks(leadId: string): Promise<TaskDto[]> {
  const sessionUser = await requireSessionUser();
  const tasks = await getLeadTasksService(sessionUser.clinicId, leadId);
  return tasks.map(toTaskDto);
}

/* -------------------------------------------------------------------------
 * Phase 2 Task 16 — the Global Tasks page.
 * ---------------------------------------------------------------------- */

/** ISO-string DTO for one Global Tasks list row — same fields as `TaskDto`
 * above, plus the originating Lead (`null` for a leadless task) so
 * `TasksListTable.tsx` can render a `<Link>` to it. */
export interface TaskListRowDto {
  id: string;
  title: string;
  type: string;
  status: string;
  dueAt: string;
  completedAt: string | null;
  assignedTo: { id: string; name: string | null; email: string | null } | null;
  lead: { id: string; fullName: string | null; phoneRaw: string } | null;
}

export interface ListTasksResultDto {
  rows: TaskListRowDto[];
  total: number;
}

function toTaskListRowDto(task: TaskListRow): TaskListRowDto {
  return {
    id: task.id,
    title: task.title,
    type: task.type,
    status: task.status,
    dueAt: task.dueAt.toISOString(),
    completedAt: task.completedAt ? task.completedAt.toISOString() : null,
    assignedTo: task.assignedTo ? { id: task.assignedTo.id, name: task.assignedTo.name, email: task.assignedTo.email } : null,
    lead: task.lead ? { id: task.lead.id, fullName: task.lead.fullName, phoneRaw: task.lead.phoneRaw } : null,
  };
}

/**
 * Safely extracts pagination/filters/scope from the page's raw
 * `searchParams`, same shape as `listLeads`'s own action — `viewAll` is
 * computed here from the session (never trusted from `rawSearchParams`),
 * and `?view=all` only actually widens the query when the caller is
 * genuinely allowed to see every clinic member's tasks; a caller without
 * that permission requesting `view=all` silently gets their own tasks
 * back instead, not an error.
 */
export async function listTasks(rawSearchParams: Record<string, string | string[] | undefined>): Promise<ListTasksResultDto> {
  const sessionUser = await requireSessionUser();

  const flatParams = Object.fromEntries(
    Object.entries(rawSearchParams).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]),
  );
  const parsed = listTasksSearchParamsSchema.parse(flatParams);
  const canViewAll = sessionUser.role === "ADMIN" || sessionUser.viewAllLeads;
  const viewAll = canViewAll && parsed.view === "all";
  const clinicTimezone = await getClinicTimezoneService();

  const result = await listTasksService(
    sessionUser.clinicId,
    {
      page: parsed.page,
      perPage: parsed.perPage,
      filters: {
        status: parsed.status,
        dateRange: { from: parsed.dateFrom, to: parsed.dateTo },
        agentId: parsed.agentId,
        dueToday: parsed.dueToday,
        overdue: parsed.overdue,
      },
      scope: { userId: sessionUser.id, viewAll },
    },
    clinicTimezone,
  );

  return { rows: result.rows.map(toTaskListRowDto), total: result.total };
}
