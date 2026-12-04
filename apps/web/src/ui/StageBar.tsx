import { PIPELINE, type PhaseIndex } from "./format";

export function StageTrack({ index, failed }: { index: PhaseIndex; failed?: boolean }) {
  return (
    <div className="stages" aria-hidden>
      {PIPELINE.map((label, step) => {
        const state = step < index ? "done" : step === index ? (failed ? "fail" : "on") : "";
        return (
          <span key={label} className={`stage-step ${state}`}>
            {label}
            {step < PIPELINE.length - 1 && <i />}
          </span>
        );
      })}
    </div>
  );
}

export function Stepper({ index, failed, complete }: { index: PhaseIndex; failed?: boolean; complete?: boolean }) {
  return (
    <div className="stepper" role="list" aria-label="找数、处理、质检、发布">
      {PIPELINE.map((label, step) => {
        const done = complete || step < index;
        const current = !complete && step === index;
        const state = done ? "done" : current ? (failed ? "fail" : "current") : "";
        return (
          <div key={label} className={`step ${state}`} role="listitem">
            <span className="step-dot">{done ? <Check /> : step + 1}</span>
            <span>{label}</span>
            {step < PIPELINE.length - 1 && <span className={`step-line ${done ? "done" : ""}`} />}
          </div>
        );
      })}
    </div>
  );
}

function Check() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
      <path d="M2.2 6.2 4.7 8.7 9.8 3.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
