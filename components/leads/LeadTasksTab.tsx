"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { clinicFormatter } from "@/lib/datetime";
import { createTask, updateTaskStatus, type TaskDto } from "@/app/actions/tasks";
import { createTaskSchema, type CreateTaskFormInput, type CreateTaskInput } from "@/lib/validation/crm";
import type { LeadDetailDto } from "@/app/actions/leads";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_INPUT =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400";
const FIELD_ERROR = "mt-1 text-xs font-medium text-red-600";

const TASK_TYPE_VALUES = [
  { value: "GENERIC", key: "general" },
  { value: "CALL", key: "call" },
  { value: "WHATSAPP", key: "whatsapp" },
  { value: "EMAIL", key: "email" },
  { value: "MEETING", key: "meeting" },
] as const;

interface Option {
  id: string;
  label: string;
}

interface LeadTasksTabProps {
  lead: LeadDetailDto;
  tasks: TaskDto[];
  agents: Option[];
  currentUserId: string;
  clinicTimezone: string;
}

/**
 * Client Component per this task's own spec. `tasks` arrives as a plain
 * prop from the Server Component page, same as `lead.services`/`lead.tags`
 * elsewhere on this page — after `createTask`/`updateTaskStatus` succeed
 * (both real Server Actions that call `revalidatePath`), Next re-fetches
 * the route's Server Components and this prop updates on its own; no local
 * task-list state or manual `router.refresh()` needed, matching
 * `LeadServicesTab.tsx`'s own established pattern.
 */
export function LeadTasksTab({ lead, tasks, agents, currentUserId, clinicTimezone }: LeadTasksTabProps) {
  const locale = useLocale();
  const t = useTranslations("Leads.tasksTab");
  const formatter = clinicFormatter({ timezone: clinicTimezone }, locale);

  return (
    <div className="flex flex-col gap-6">
      <QuickAddTaskForm leadId={lead.id} agents={agents} currentUserId={currentUserId} />

      {tasks.length === 0 ? (
        <p className="text-sm text-slate-400">{t("noTasks")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} formatter={formatter} />
          ))}
        </ul>
      )}
    </div>
  );
}

function QuickAddTaskForm({ leadId, agents, currentUserId }: { leadId: string; agents: Option[]; currentUserId: string }) {
  const t = useTranslations("Leads.tasksTab");
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateTaskFormInput, unknown, CreateTaskInput>({
    resolver: zodResolver(createTaskSchema),
    defaultValues: {
      title: "",
      description: "",
      type: "GENERIC",
      dueAt: "",
      assignedToId: currentUserId,
    },
  });
  const [serverError, setServerError] = useState<string | null>(null);

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    void (async () => {
      // `leadId` is this tab's own context, not a field the agent picks —
      // merged in here rather than registered as a hidden form field.
      const result = await createTask({ ...values, leadId });
      if ("error" in result) {
        setServerError(result.error);
        return;
      }
      reset({ title: "", description: "", type: "GENERIC", dueAt: "", assignedToId: currentUserId });
    })();
  });

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4 rounded-3xl bg-white p-5 shadow-card">
      <span className={FIELD_LABEL}>{t("quickAddTask")}</span>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2 lg:col-span-1">
          <label htmlFor="taskTitle" className={FIELD_LABEL}>
            {t("title")}
          </label>
          <input id="taskTitle" disabled={isSubmitting} className={FIELD_INPUT} {...register("title")} />
          {errors.title ? <p className={FIELD_ERROR}>{errors.title.message}</p> : null}
        </div>

        <div>
          <label htmlFor="taskType" className={FIELD_LABEL}>
            {t("type")}
          </label>
          <select id="taskType" disabled={isSubmitting} className={FIELD_INPUT} {...register("type")}>
            {TASK_TYPE_VALUES.map((option) => (
              <option key={option.value} value={option.value}>
                {t(`types.${option.key}`)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="taskDueAt" className={FIELD_LABEL}>
            {t("due")}
          </label>
          <input id="taskDueAt" type="datetime-local" disabled={isSubmitting} className={FIELD_INPUT} {...register("dueAt")} />
          {errors.dueAt ? <p className={FIELD_ERROR}>{errors.dueAt.message}</p> : null}
        </div>

        <div>
          <label htmlFor="taskAssignee" className={FIELD_LABEL}>
            {t("assignee")}
          </label>
          <select id="taskAssignee" disabled={isSubmitting} className={FIELD_INPUT} {...register("assignedToId")}>
            <option value="">{t("unassigned")}</option>
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="taskDescription" className={FIELD_LABEL}>
          {t("description")}
        </label>
        <input
          id="taskDescription"
          disabled={isSubmitting}
          placeholder={t("descriptionPlaceholder")}
          className={FIELD_INPUT}
          {...register("description")}
        />
      </div>

      {serverError ? <p className={FIELD_ERROR}>{serverError}</p> : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="w-fit rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isSubmitting ? t("adding") : t("addTask")}
      </button>
    </form>
  );
}

function TaskRow({ task, formatter }: { task: TaskDto; formatter: Intl.DateTimeFormat }) {
  const t = useTranslations("Leads.tasksTab");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleComplete = () => {
    setError(null);
    startTransition(async () => {
      const result = await updateTaskStatus({ id: task.id, status: "DONE" });
      if ("error" in result) setError(result.error);
    });
  };

  const isResolved = task.status !== "OPEN";

  const taskTypeLabel: Record<string, string> = {
    GENERIC: t("types.general"),
    CALL: t("types.call"),
    WHATSAPP: t("types.whatsapp"),
    EMAIL: t("types.email"),
    MEETING: t("types.meeting"),
  };

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 px-4 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex items-center gap-2">
          <span className="shrink-0 rounded-full bg-navy-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[.08em] text-navy-800">
            {taskTypeLabel[task.type] ?? task.type}
          </span>
          <span className={`truncate text-sm font-semibold ${isResolved ? "text-slate-400 line-through" : "text-navy-800"}`}>
            {task.title}
          </span>
        </div>
        <span className="text-xs text-slate-400">
          {t("dueOn", { date: formatter.format(new Date(task.dueAt)) })}
          {task.assignedTo ? ` · ${task.assignedTo.name || task.assignedTo.email || t("unknownAgent")}` : ` · ${t("unassigned")}`}
        </span>
        {error ? <span className="text-xs font-medium text-red-600">{error}</span> : null}
      </div>

      {task.status === "OPEN" ? (
        <button
          type="button"
          onClick={handleComplete}
          disabled={isPending}
          className="shrink-0 rounded-full border border-navy-800/20 bg-white px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 shadow-sm transition hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPending ? t("saving") : t("markDone")}
        </button>
      ) : (
        <span className={`shrink-0 text-xs font-bold uppercase ${task.status === "DONE" ? "text-emerald-600" : "text-slate-400"}`}>
          {task.status === "DONE" ? t("done") : t("cancelled")}
        </span>
      )}
    </li>
  );
}
