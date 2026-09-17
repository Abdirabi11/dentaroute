"use server";

import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { createTaskSchema, updateTaskStatusSchema } from "@/lib/validation/crm";
import {
  createTask as createTaskService,
  getLeadTasks as getLeadTasksService,
  updateTaskStatus as updateTaskStatusService,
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
