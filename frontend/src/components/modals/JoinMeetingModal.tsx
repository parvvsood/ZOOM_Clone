"use client";

import type { FormEvent, RefObject } from "react";
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MicOff, Video, VideoOff } from "lucide-react";

import { verifyMeetingForJoinAction } from "@/lib/meeting-actions";
import {
  type JoinMeetingErrors,
  type ValidatedJoinMeeting,
  validateJoinMeetingForm,
} from "@/lib/meeting-utils";
import { savePreJoinState } from "@/lib/prejoin-storage";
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
  const router = useRouter();
  const meetingInputId = useId();
  const meetingHintId = useId();
  const meetingErrorId = useId();
  const displayNameId = useId();
  const displayNameErrorId = useId();

  const displayNameRef = useRef<HTMLInputElement>(null);
  const submitLockRef = useRef(false);

  const [meetingInput, setMeetingInput] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [muteMic, setMuteMic] = useState(false);
  const [turnOffCamera, setTurnOffCamera] = useState(false);
  const [errors, setErrors] = useState<JoinMeetingErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLockRef.current) {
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
      setSubmitError(null);
      if (result.errors.meetingInput) {
        initialFocusRef.current?.focus();
      } else if (result.errors.displayName) {
        displayNameRef.current?.focus();
      }
      return;
    }

    submitLockRef.current = true;
    setErrors({});
    setSubmitError(null);
    setIsChecking(true);

    try {
      const lookup = await verifyMeetingForJoinAction(result.data.meetingCode);
      if (!lookup.ok) {
        setSubmitError(lookup.message);
        return;
      }

      savePreJoinState(lookup.meeting.meetingCode, {
        displayName: result.data.displayName,
        muteMic: result.data.muteMic,
        turnOffCamera: result.data.turnOffCamera,
      });

      onValidatedSubmit?.(result.data);
      onClose();
      router.push(`/join/${lookup.meeting.meetingCode}`);
    } finally {
      submitLockRef.current = false;
      setIsChecking(false);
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
          disabled={isChecking}
          onChange={(event) => {
            setMeetingInput(event.target.value);
            if (errors.meetingInput) {
              setErrors((prev) => ({ ...prev, meetingInput: undefined }));
            }
            if (submitError) {
              setSubmitError(null);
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
          className={`mt-1.5 block w-full rounded-xl border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-0 disabled:opacity-60 ${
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
          disabled={isChecking}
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
          className={`mt-1.5 block w-full rounded-xl border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-0 disabled:opacity-60 ${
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
          Pre-Join Audio &amp; Video Preferences
        </legend>

        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink">
          <input
            type="checkbox"
            checked={muteMic}
            disabled={isChecking}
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
            disabled={isChecking}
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
          disabled={isChecking}
          onClick={onClose}
          className="inline-flex items-center justify-center rounded-xl border border-border-subtle bg-surface px-4 py-2.5 text-sm font-medium text-ink-secondary transition-colors hover:bg-muted-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isChecking}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-zoom-blue px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-zoom-blue-hover disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
        >
          <Video className="h-4 w-4" aria-hidden="true" />
          <span>{isChecking ? "Checking..." : "Continue to Lobby"}</span>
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
      subtitle="Enter a 10-digit meeting ID or invitation link to enter the pre-join lobby."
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
