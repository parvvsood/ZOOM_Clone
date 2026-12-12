"use client";

import type { FormEvent, RefObject } from "react";
import { useId, useRef, useState } from "react";
import { CheckCircle2, MicOff, Video, VideoOff } from "lucide-react";

import {
  type JoinMeetingErrors,
  type ValidatedJoinMeeting,
  validateJoinMeetingForm,
} from "@/lib/meeting-utils";
import { Modal } from "./Modal";

interface JoinMeetingModalProps {
  isOpen: boolean;
  onClose: () => void;
  returnFocusTo: RefObject<HTMLElement | null>;
  onValidatedSubmit?: (data: ValidatedJoinMeeting) => void;
}

interface JoinMeetingFormBodyProps {
  onClose: () => void;
  initialFocusRef: RefObject<HTMLInputElement | null>;
  onValidatedSubmit?: (data: ValidatedJoinMeeting) => void;
}

function JoinMeetingFormBody({
  onClose,
  initialFocusRef,
  onValidatedSubmit,
}: JoinMeetingFormBodyProps) {
  const meetingInputId = useId();
  const meetingHintId = useId();
  const meetingErrorId = useId();
  const displayNameId = useId();
  const displayNameErrorId = useId();

  const displayNameRef = useRef<HTMLInputElement>(null);
  const doneButtonRef = useRef<HTMLButtonElement>(null);
  const submitLockRef = useRef(false);

  const [meetingInput, setMeetingInput] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [muteMic, setMuteMic] = useState(false);
  const [turnOffCamera, setTurnOffCamera] = useState(false);
  const [errors, setErrors] = useState<JoinMeetingErrors>({});
  const [validatedData, setValidatedData] =
    useState<ValidatedJoinMeeting | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLockRef.current || validatedData) {
      return;
    }

    const result = validateJoinMeetingForm({
      meetingInput,
      displayName,
      muteMic,
      turnOffCamera,
    });

    if (!result.ok) {
      setErrors(result.errors);
      if (result.errors.meetingInput) {
        initialFocusRef.current?.focus();
      } else if (result.errors.displayName) {
        displayNameRef.current?.focus();
      }
      return;
    }

    submitLockRef.current = true;
    setErrors({});
    setValidatedData(result.data);
    onValidatedSubmit?.(result.data);
    window.requestAnimationFrame(() => {
      doneButtonRef.current?.focus();
    });
  };

  if (validatedData) {
    return (
      <div className="space-y-5">
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900"
        >
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600"
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold">
              Join details validated and ready
            </p>
            <p className="text-xs text-emerald-800">
              Preview only — pre-join lobby routing and backend verification
              will be connected in Issue #9.
            </p>
          </div>
        </div>

        <dl className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-canvas text-sm">
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <dt className="text-xs font-medium text-ink-muted">Meeting ID</dt>
            <dd className="font-mono font-semibold text-ink">
              {validatedData.meetingCode}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <dt className="text-xs font-medium text-ink-muted">Display Name</dt>
            <dd className="truncate font-medium text-ink">
              {validatedData.displayName}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <dt className="text-xs font-medium text-ink-muted">
              Audio Preference
            </dt>
            <dd className="text-xs font-medium text-ink-secondary">
              {validatedData.muteMic ? "Muted on join" : "Unmuted on join"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <dt className="text-xs font-medium text-ink-muted">
              Video Preference
            </dt>
            <dd className="text-xs font-medium text-ink-secondary">
              {validatedData.turnOffCamera
                ? "Camera off on join"
                : "Camera on on join"}
            </dd>
          </div>
        </dl>

        <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => {
              submitLockRef.current = false;
              setValidatedData(null);
            }}
            className="inline-flex items-center justify-center rounded-xl border border-border-subtle bg-surface px-4 py-2.5 text-sm font-medium text-ink-secondary transition-colors hover:bg-muted-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
          >
            Edit Details
          </button>
          <button
            ref={doneButtonRef}
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center rounded-xl bg-zoom-blue px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-zoom-blue-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div>
        <label
          htmlFor={meetingInputId}
          className="block text-sm font-medium text-ink"
        >
          Meeting ID or Invitation Link{" "}
          <span className="text-status-danger">*</span>
        </label>
        <input
          ref={initialFocusRef}
          id={meetingInputId}
          name="meetingInput"
          type="text"
          value={meetingInput}
          onChange={(event) => {
            setMeetingInput(event.target.value);
            if (errors.meetingInput) {
              setErrors((prev) => ({ ...prev, meetingInput: undefined }));
            }
          }}
          placeholder="123-456-7890 or https://.../join/123-456-7890"
          aria-required="true"
          aria-invalid={Boolean(errors.meetingInput)}
          aria-describedby={
            errors.meetingInput
              ? `${meetingHintId} ${meetingErrorId}`
              : meetingHintId
          }
          className={`mt-1.5 block w-full rounded-xl border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-0 ${
            errors.meetingInput
              ? "border-status-danger focus-visible:outline-status-danger"
              : "border-border-subtle focus-visible:outline-zoom-blue"
          }`}
        />
        <p id={meetingHintId} className="mt-1 text-xs text-ink-muted">
          Supports 10-digit IDs (123-456-7890) or /join/ and /room/ invite URLs.
        </p>
        {errors.meetingInput && (
          <p
            id={meetingErrorId}
            role="alert"
            className="mt-1.5 text-xs font-medium text-status-danger"
          >
            {errors.meetingInput}
          </p>
        )}
      </div>

      <div>
        <label
          htmlFor={displayNameId}
          className="block text-sm font-medium text-ink"
        >
          Display Name{" "}
          <span className="text-status-danger">*</span>
        </label>
        <input
          ref={displayNameRef}
          id={displayNameId}
          name="displayName"
          type="text"
          maxLength={50}
          value={displayName}
          onChange={(event) => {
            setDisplayName(event.target.value);
            if (errors.displayName) {
              setErrors((prev) => ({ ...prev, displayName: undefined }));
            }
          }}
          placeholder="Enter your name (2–50 characters)"
          aria-required="true"
          aria-invalid={Boolean(errors.displayName)}
          aria-describedby={errors.displayName ? displayNameErrorId : undefined}
          className={`mt-1.5 block w-full rounded-xl border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-0 ${
            errors.displayName
              ? "border-status-danger focus-visible:outline-status-danger"
              : "border-border-subtle focus-visible:outline-zoom-blue"
          }`}
        />
        {errors.displayName && (
          <p
            id={displayNameErrorId}
            role="alert"
            className="mt-1.5 text-xs font-medium text-status-danger"
          >
            {errors.displayName}
          </p>
        )}
      </div>

      <fieldset className="space-y-2.5 rounded-xl border border-border-subtle bg-canvas p-3.5">
        <legend className="px-1 text-xs font-semibold text-ink-secondary">
          Join Preferences (UI Only)
        </legend>

        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink">
          <input
            type="checkbox"
            checked={muteMic}
            onChange={(event) => setMuteMic(event.target.checked)}
            className="h-4 w-4 rounded border-border-strong text-zoom-blue accent-zoom-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
          />
          <MicOff className="h-4 w-4 text-ink-muted" aria-hidden="true" />
          <span>Mute my microphone on join</span>
        </label>

        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink">
          <input
            type="checkbox"
            checked={turnOffCamera}
            onChange={(event) => setTurnOffCamera(event.target.checked)}
            className="h-4 w-4 rounded border-border-strong text-zoom-blue accent-zoom-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
          />
          <VideoOff className="h-4 w-4 text-ink-muted" aria-hidden="true" />
          <span>Turn off my camera on join</span>
        </label>
      </fieldset>

      <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center justify-center rounded-xl border border-border-subtle bg-surface px-4 py-2.5 text-sm font-medium text-ink-secondary transition-colors hover:bg-muted-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-zoom-blue px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-zoom-blue-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
        >
          <Video className="h-4 w-4" aria-hidden="true" />
          <span>Validate &amp; Review</span>
        </button>
      </div>
    </form>
  );
}

export function JoinMeetingModal({
  isOpen,
  onClose,
  returnFocusTo,
  onValidatedSubmit,
}: JoinMeetingModalProps) {
  const initialFocusRef = useRef<HTMLInputElement>(null);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Join Meeting"
      subtitle="Enter a 10-digit meeting ID or invitation link to validate your entry."
      returnFocusTo={returnFocusTo}
      initialFocusRef={initialFocusRef}
    >
      {isOpen && (
        <JoinMeetingFormBody
          onClose={onClose}
          initialFocusRef={initialFocusRef}
          onValidatedSubmit={onValidatedSubmit}
        />
      )}
    </Modal>
  );
}
