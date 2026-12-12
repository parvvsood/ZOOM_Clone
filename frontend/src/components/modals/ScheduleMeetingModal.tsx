"use client";

import type { FormEvent, RefObject } from "react";
import { useId, useRef, useState, useSyncExternalStore } from "react";
import { Calendar, Globe } from "lucide-react";

import { scheduleMeetingAction } from "@/lib/meeting-actions";
import {
  DURATION_OPTIONS,
  type ScheduleMeetingErrors,
  type ValidatedScheduleMeeting,
  getDefaultScheduleDateTime,
  validateScheduleMeetingForm,
} from "@/lib/meeting-utils";
import { Modal } from "./Modal";

export interface ScheduledMeetingCreated {
  meetingCode: string;
  title: string;
  date: string;
  startTime: string;
  durationMinutes: number;
}

interface ScheduleMeetingModalProps {
  isOpen: boolean;
  onClose: () => void;
  returnFocusTo: RefObject<HTMLElement | null>;
  onValidatedSubmit?: (data: ValidatedScheduleMeeting) => void;
  onMeetingScheduled?: (created: ScheduledMeetingCreated) => Promise<void> | void;
}

interface ScheduleMeetingFormBodyProps {
  onClose: () => void;
  initialFocusRef: RefObject<HTMLInputElement | null>;
  onValidatedSubmit?: (data: ValidatedScheduleMeeting) => void;
  onMeetingScheduled?: (created: ScheduledMeetingCreated) => Promise<void> | void;
}

const noopSubscribe = () => () => {};

function getLocalTimezoneLabel(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "Local timezone";
}

function getServerTimezoneLabel(): string {
  return "Local timezone";
}

function ScheduleMeetingFormBody({
  onClose,
  initialFocusRef,
  onValidatedSubmit,
  onMeetingScheduled,
}: ScheduleMeetingFormBodyProps) {
  const titleId = useId();
  const titleErrorId = useId();
  const descriptionId = useId();
  const descriptionErrorId = useId();
  const dateId = useId();
  const dateErrorId = useId();
  const timeId = useId();
  const timeErrorId = useId();
  const durationId = useId();
  const durationErrorId = useId();

  const dateRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const submitLockRef = useRef(false);

  const timezoneLabel = useSyncExternalStore(
    noopSubscribe,
    getLocalTimezoneLabel,
    getServerTimezoneLabel,
  );

  const [defaults] = useState(() => getDefaultScheduleDateTime());
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(defaults.date);
  const [startTime, setStartTime] = useState(defaults.startTime);
  const [durationMinutes, setDurationMinutes] = useState<number>(
    defaults.durationMinutes,
  );
  const [errors, setErrors] = useState<ScheduleMeetingErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLockRef.current) {
      return;
    }

    const result = validateScheduleMeetingForm({
      title,
      description,
      date,
      startTime,
      durationMinutes,
    });

    if (!result.ok) {
      setErrors(result.errors);
      setSubmitError(null);
      if (result.errors.title) {
        initialFocusRef.current?.focus();
      } else if (result.errors.date) {
        dateRef.current?.focus();
      } else if (result.errors.startTime) {
        timeRef.current?.focus();
      }
      return;
    }

    submitLockRef.current = true;
    setErrors({});
    setSubmitError(null);
    setIsSubmitting(true);

    try {
      const apiResult = await scheduleMeetingAction(result.data);
      if (!apiResult.ok) {
        setSubmitError(apiResult.message);
        return;
      }

      onValidatedSubmit?.(result.data);
      await onMeetingScheduled?.({
        meetingCode: apiResult.meetingCode,
        title: apiResult.title,
        date: result.data.date,
        startTime: result.data.startTime,
        durationMinutes: result.data.durationMinutes,
      });
      onClose();
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
      {submitError && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900"
        >
          {submitError}
        </p>
      )}

      <div>
        <label htmlFor={titleId} className="block text-sm font-medium text-ink">
          Meeting Title{" "}
          <span className="text-status-danger">*</span>
        </label>
        <input
          ref={initialFocusRef}
          id={titleId}
          name="title"
          type="text"
          maxLength={100}
          value={title}
          disabled={isSubmitting}
          onChange={(event) => {
            setTitle(event.target.value);
            if (errors.title) {
              setErrors((prev) => ({ ...prev, title: undefined }));
            }
          }}
          placeholder="e.g., Weekly Engineering Sync"
          aria-required="true"
          aria-invalid={Boolean(errors.title)}
          aria-describedby={errors.title ? titleErrorId : undefined}
          className={`mt-1.5 block w-full rounded-xl border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-0 disabled:opacity-60 ${
            errors.title
              ? "border-status-danger focus-visible:outline-status-danger"
              : "border-border-subtle focus-visible:outline-zoom-blue"
          }`}
        />
        {errors.title && (
          <p
            id={titleErrorId}
            role="alert"
            className="mt-1.5 text-xs font-medium text-status-danger"
          >
            {errors.title}
          </p>
        )}
      </div>

      <div>
        <label
          htmlFor={descriptionId}
          className="block text-sm font-medium text-ink"
        >
          Description{" "}
          <span className="text-xs font-normal text-ink-muted">(Optional)</span>
        </label>
        <textarea
          id={descriptionId}
          name="description"
          rows={3}
          maxLength={500}
          value={description}
          disabled={isSubmitting}
          onChange={(event) => {
            setDescription(event.target.value);
            if (errors.description) {
              setErrors((prev) => ({ ...prev, description: undefined }));
            }
          }}
          placeholder="Add an agenda or meeting notes..."
          aria-invalid={Boolean(errors.description)}
          aria-describedby={errors.description ? descriptionErrorId : undefined}
          className={`mt-1.5 block w-full resize-none rounded-xl border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-0 disabled:opacity-60 ${
            errors.description
              ? "border-status-danger focus-visible:outline-status-danger"
              : "border-border-subtle focus-visible:outline-zoom-blue"
          }`}
        />
        {errors.description && (
          <p
            id={descriptionErrorId}
            role="alert"
            className="mt-1.5 text-xs font-medium text-status-danger"
          >
            {errors.description}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <div>
          <label
            htmlFor={dateId}
            className="block text-sm font-medium text-ink"
          >
            Date <span className="text-status-danger">*</span>
          </label>
          <input
            ref={dateRef}
            id={dateId}
            name="date"
            type="date"
            value={date}
            disabled={isSubmitting}
            onChange={(event) => {
              setDate(event.target.value);
              if (errors.date || errors.startTime) {
                setErrors((prev) => ({
                  ...prev,
                  date: undefined,
                  startTime: undefined,
                }));
              }
            }}
            aria-required="true"
            aria-invalid={Boolean(errors.date)}
            aria-describedby={errors.date ? dateErrorId : undefined}
            className={`mt-1.5 block w-full rounded-xl border bg-surface px-3.5 py-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-0 disabled:opacity-60 ${
              errors.date
                ? "border-status-danger focus-visible:outline-status-danger"
                : "border-border-subtle focus-visible:outline-zoom-blue"
            }`}
          />
          {errors.date && (
            <p
              id={dateErrorId}
              role="alert"
              className="mt-1.5 text-xs font-medium text-status-danger"
            >
              {errors.date}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor={timeId}
            className="block text-sm font-medium text-ink"
          >
            Start Time{" "}
            <span className="text-status-danger">*</span>
          </label>
          <input
            ref={timeRef}
            id={timeId}
            name="startTime"
            type="time"
            value={startTime}
            disabled={isSubmitting}
            onChange={(event) => {
              setStartTime(event.target.value);
              if (errors.startTime || errors.date) {
                setErrors((prev) => ({
                  ...prev,
                  startTime: undefined,
                  date: undefined,
                }));
              }
            }}
            aria-required="true"
            aria-invalid={Boolean(errors.startTime)}
            aria-describedby={errors.startTime ? timeErrorId : undefined}
            className={`mt-1.5 block w-full rounded-xl border bg-surface px-3.5 py-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-0 disabled:opacity-60 ${
              errors.startTime
                ? "border-status-danger focus-visible:outline-status-danger"
                : "border-border-subtle focus-visible:outline-zoom-blue"
            }`}
          />
          {errors.startTime && (
            <p
              id={timeErrorId}
              role="alert"
              className="mt-1.5 text-xs font-medium text-status-danger"
            >
              {errors.startTime}
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <div>
          <label
            htmlFor={durationId}
            className="block text-sm font-medium text-ink"
          >
            Duration
          </label>
          <select
            id={durationId}
            name="durationMinutes"
            value={durationMinutes}
            disabled={isSubmitting}
            onChange={(event) => setDurationMinutes(Number(event.target.value))}
            aria-invalid={Boolean(errors.durationMinutes)}
            aria-describedby={
              errors.durationMinutes ? durationErrorId : undefined
            }
            className="mt-1.5 block w-full rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-zoom-blue disabled:opacity-60"
          >
            {DURATION_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {errors.durationMinutes && (
            <p
              id={durationErrorId}
              role="alert"
              className="mt-1.5 text-xs font-medium text-status-danger"
            >
              {errors.durationMinutes}
            </p>
          )}
        </div>

        <div>
          <span className="block text-sm font-medium text-ink">Timezone</span>
          <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-border-subtle bg-canvas px-3.5 py-2.5 text-sm text-ink-secondary">
            <Globe className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
            <span className="truncate">{timezoneLabel}</span>
          </div>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          disabled={isSubmitting}
          onClick={onClose}
          className="inline-flex items-center justify-center rounded-xl border border-border-subtle bg-surface px-4 py-2.5 text-sm font-medium text-ink-secondary transition-colors hover:bg-muted-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-zoom-blue px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-zoom-blue-hover disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
        >
          <Calendar className="h-4 w-4" aria-hidden="true" />
          <span>{isSubmitting ? "Scheduling..." : "Schedule Meeting"}</span>
        </button>
      </div>
    </form>
  );
}

export function ScheduleMeetingModal({
  isOpen,
  onClose,
  returnFocusTo,
  onValidatedSubmit,
  onMeetingScheduled,
}: ScheduleMeetingModalProps) {
  const initialFocusRef = useRef<HTMLInputElement>(null);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Schedule Meeting"
      subtitle="Plan an upcoming meeting with title, date, time, and duration."
      returnFocusTo={returnFocusTo}
      initialFocusRef={initialFocusRef}
    >
      {isOpen && (
        <ScheduleMeetingFormBody
          onClose={onClose}
          initialFocusRef={initialFocusRef}
          onValidatedSubmit={onValidatedSubmit}
          onMeetingScheduled={onMeetingScheduled}
        />
      )}
    </Modal>
  );
}
