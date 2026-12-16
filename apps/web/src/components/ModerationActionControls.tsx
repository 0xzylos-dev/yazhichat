import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ModerationDropdown,
  type ModerationDropdownOption,
} from './ModerationDropdown';

export type ModerationAction = 'mute' | 'restrict' | 'kick' | 'ban' | 'warn';

export type ModerationDurationChoice =
  '' | '1' | '2' | '5' | '6' | '10' | '12' | '24' | '30' | 'custom';

export type ModerationDurationUnit = 'minutes' | 'hours' | 'days';

export interface ModerationDurationState {
  choice: ModerationDurationChoice;
  customAmount: string;
  customUnit: ModerationDurationUnit;
}

const MINUTE_OPTIONS: Array<
  ModerationDropdownOption<Exclude<ModerationDurationChoice, ''>>
> = [
  { value: '2', label: '2 min' },
  { value: '5', label: '5 min' },
  { value: '10', label: '10 min' },
  { value: '30', label: '30 min' },
  { value: 'custom', label: 'Custom duration…' },
];

const RESTRICT_OPTIONS: Array<
  ModerationDropdownOption<Exclude<ModerationDurationChoice, ''>>
> = [
  { value: '1', label: '1 hr' },
  { value: '2', label: '2 hr' },
  { value: '6', label: '6 hr' },
  { value: '12', label: '12 hr' },
  { value: '24', label: '24 hr' },
  { value: 'custom', label: 'Custom duration…' },
];

const UNIT_OPTIONS: Array<{
  value: ModerationDurationUnit;
  label: string;
}> = [
  { value: 'minutes', label: 'min' },
  { value: 'hours', label: 'hr' },
  { value: 'days', label: 'day' },
];

export function getDefaultModerationDuration(
  action: ModerationAction,
): ModerationDurationState {
  if (action === 'restrict') {
    return { choice: '1', customAmount: '1', customUnit: 'hours' };
  }
  if (action === 'mute') {
    return { choice: '30', customAmount: '2', customUnit: 'minutes' };
  }
  if (action === 'kick') {
    return { choice: '2', customAmount: '2', customUnit: 'minutes' };
  }
  return { choice: '', customAmount: '', customUnit: 'minutes' };
}

export function getModerationDurationMinutes(
  action: ModerationAction,
  duration: ModerationDurationState,
): number | null {
  if (action === 'ban' || action === 'warn' || !duration.choice) return null;
  const isCustom = duration.choice === 'custom';
  const amount = isCustom
    ? Number(duration.customAmount)
    : Number(duration.choice);
  if (!Number.isInteger(amount)) return null;
  const unit = isCustom
    ? duration.customUnit
    : action === 'restrict'
      ? 'hours'
      : 'minutes';
  if (action === 'restrict' && unit === 'minutes') return null;
  const minutes =
    amount * (unit === 'days' ? 1_440 : unit === 'hours' ? 60 : 1);
  const minimum = action === 'restrict' ? 60 : 2;
  const maximum =
    action === 'restrict' ? 43_200 : action === 'mute' ? 10_080 : 525_600;
  return minutes >= minimum && minutes <= maximum ? minutes : null;
}

function formatDuration(minutes: number): string {
  if (minutes % 1_440 === 0) {
    const days = minutes / 1_440;
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  if (minutes % 60 === 0) return `${minutes / 60} hr`;
  return `${minutes} min`;
}

function CustomDurationDialog({
  action,
  initialDuration,
  onCancel,
  onSave,
}: {
  action: Exclude<ModerationAction, 'ban' | 'warn'>;
  initialDuration: ModerationDurationState;
  onCancel: () => void;
  onSave: (amount: string, unit: ModerationDurationUnit) => void;
}) {
  const [amount, setAmount] = useState(
    initialDuration.customAmount ||
      (action === 'restrict' ? '1' : action === 'mute' ? '2' : '2'),
  );
  const [unit, setUnit] = useState<ModerationDurationUnit>(
    action === 'restrict'
      ? initialDuration.customUnit === 'days'
        ? 'days'
        : 'hours'
      : initialDuration.customUnit,
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const allowedUnits =
    action === 'restrict'
      ? UNIT_OPTIONS.filter(({ value }) => value !== 'minutes')
      : UNIT_OPTIONS;
  const minimum = action === 'restrict' || unit !== 'minutes' ? 1 : 2;
  const maximum =
    action === 'restrict'
      ? unit === 'days'
        ? 30
        : 720
      : action === 'mute'
        ? unit === 'days'
          ? 7
          : unit === 'hours'
            ? 168
            : 10_080
        : unit === 'days'
          ? 365
          : unit === 'hours'
            ? 8_760
            : 525_600;
  const numericAmount = Number(amount);
  const valid =
    Number.isInteger(numericAmount) &&
    numericAmount >= minimum &&
    numericAmount <= maximum;

  useEffect(() => {
    inputRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [onCancel]);

  return createPortal(
    <div
      className="reports-custom-duration-backdrop"
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <section
        className="reports-custom-duration-popup"
        role="dialog"
        aria-modal="true"
        aria-labelledby="moderation-custom-duration-title"
      >
        <div className="reports-custom-duration-heading">
          <strong id="moderation-custom-duration-title">Custom duration</strong>
          <button
            type="button"
            className="reports-custom-duration-close"
            aria-label="Close custom duration"
            onClick={onCancel}
          >
            ×
          </button>
        </div>
        <div className="reports-custom-duration-fields">
          <label htmlFor="moderation-custom-duration-amount">Duration</label>
          <input
            ref={inputRef}
            id="moderation-custom-duration-amount"
            type="number"
            min={minimum}
            max={maximum}
            step="1"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
          <select
            aria-label="Custom duration unit"
            value={unit}
            onChange={(event) => {
              const nextUnit = allowedUnits.find(
                (option) => option.value === event.target.value,
              );
              if (nextUnit) setUnit(nextUnit.value);
            }}
          >
            {allowedUnits.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <span className="reports-custom-duration-hint">
          {action === 'restrict'
            ? 'Choose 1 hour to 30 days.'
            : action === 'mute'
              ? 'Choose 2 minutes to 7 days.'
              : 'Choose 2 minutes to 365 days.'}
        </span>
        <div className="reports-custom-duration-actions">
          <button
            type="button"
            className="reports-action-btn muted"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="reports-action-btn"
            disabled={!valid}
            onClick={() => onSave(amount, unit)}
          >
            Save duration
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}

export function ModerationActionControls<T extends ModerationAction>({
  id,
  actions,
  action,
  duration,
  disabled,
  onActionChange,
  onDurationChange,
}: {
  id: string;
  actions: Array<ModerationDropdownOption<T>>;
  action: T | '';
  duration: ModerationDurationState;
  disabled: boolean;
  onActionChange: (action: T) => void;
  onDurationChange: (updates: Partial<ModerationDurationState>) => void;
}) {
  const [customDurationOpen, setCustomDurationOpen] = useState(false);
  const durationMinutes = action
    ? getModerationDurationMinutes(action, duration)
    : null;
  const durationOptions: Array<
    ModerationDropdownOption<
      Exclude<ModerationDurationChoice, ''> | 'permanent'
    >
  > =
    action === 'ban'
      ? [{ value: 'permanent', label: 'Permanent' }]
      : action === 'restrict'
        ? RESTRICT_OPTIONS
        : action === 'mute' || action === 'kick'
          ? MINUTE_OPTIONS
          : [];
  const durationChoice =
    action === 'ban'
      ? 'permanent'
      : duration.choice === 'custom' && durationMinutes !== null
        ? 'custom'
        : duration.choice;
  const durationOptionsWithValue = durationOptions.map((option) =>
    option.value === 'custom' &&
    duration.choice === 'custom' &&
    durationMinutes !== null
      ? { ...option, label: formatDuration(durationMinutes) }
      : option,
  );
  const canChooseDuration =
    Boolean(action) && action !== 'ban' && action !== 'warn';

  return (
    <>
      <div className="reports-action-grid">
        <div className="reports-action-column">
          <span className="reports-control-label">Action</span>
          <ModerationDropdown
            id={`${id}-action`}
            label="Action"
            value={action}
            options={actions}
            placeholder="Select"
            disabled={disabled}
            onChange={(nextAction) => {
              setCustomDurationOpen(false);
              onActionChange(nextAction);
            }}
          />
        </div>
        <div className="reports-duration-column">
          <span className="reports-control-label">Duration</span>
          <ModerationDropdown
            id={`${id}-duration`}
            label="Duration"
            value={durationChoice}
            options={durationOptionsWithValue}
            placeholder={
              action === 'warn' ? '—' : action ? 'Select duration' : '—'
            }
            disabled={disabled || !canChooseDuration}
            onChange={(choice) => {
              if (choice === 'permanent') return;
              if (choice === 'custom') {
                setCustomDurationOpen(true);
                return;
              }
              onDurationChange({ choice });
            }}
          />
        </div>
      </div>
      {customDurationOpen &&
        action &&
        action !== 'ban' &&
        action !== 'warn' && (
          <CustomDurationDialog
            action={action}
            initialDuration={duration}
            onCancel={() => setCustomDurationOpen(false)}
            onSave={(customAmount, customUnit) => {
              onDurationChange({
                choice: 'custom',
                customAmount,
                customUnit,
              });
              setCustomDurationOpen(false);
            }}
          />
        )}
    </>
  );
}
