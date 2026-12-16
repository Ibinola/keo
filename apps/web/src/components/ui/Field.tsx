'use client';

import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { ChevronDown, CircleAlert } from 'lucide-react';
import {
  CIRCLE_TESTNET_USDC,
  contributionBaseFromEntered,
  CURRENCY_SYMBOL,
  demoRate,
  formatMinor,
  KeoError,
  parseMinor,
  WEDDING_CAPTURED_AT,
  type DisplayCurrency,
} from '@keo/shared';
import { amountErrorMessage, settlementText } from '../../lib/present';

interface FieldShellProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  children: (ids: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactNode;
}

/** Label, hint and error wiring shared by every field. Errors are linked with aria-describedby. */
export function FieldShell({ label, hint, error, optional, children }: FieldShellProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`k-field${error ? ' k-field--invalid' : ''}`}>
      <label htmlFor={id} className="k-field__label">
        {label}
        {optional && <span className="k-field__optional"> (optional)</span>}
      </label>
      {hint && (
        <p id={hintId} className="k-field__hint">
          {hint}
        </p>
      )}
      {children({ id, describedBy, invalid: Boolean(error) })}
      {error && (
        <p id={errorId} className="k-field__error">
          <CircleAlert aria-hidden size={16} />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

type TextFieldProps = Omit<ComponentProps<'input'>, 'id'> & {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
};

export function TextField({ label, hint, error, optional, className, ...input }: TextFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error} optional={optional}>
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          className={['k-input', className].filter(Boolean).join(' ')}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          required={!optional}
          {...input}
        />
      )}
    </FieldShell>
  );
}

type SelectFieldProps = Omit<ComponentProps<'select'>, 'id'> & {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  options: readonly { value: string; label: string }[];
};

/** Native select: best keyboard, screen-reader and mobile picker support for free. */
export function SelectField({ label, hint, error, options, ...select }: SelectFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error}>
      {({ id, describedBy, invalid }) => (
        <span className="k-select">
          <select
            id={id}
            className="k-input k-select__control"
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            {...select}
          >
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden size={18} className="k-select__chevron" />
        </span>
      )}
    </FieldShell>
  );
}

export function Checkbox({
  label,
  hint,
  ...input
}: Omit<ComponentProps<'input'>, 'type'> & { label: ReactNode; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className="k-check">
      <input
        id={id}
        type="checkbox"
        className="k-check__box"
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...input}
      />
      <span className="k-check__text">
        <label htmlFor={id}>{label}</label>
        {hint && (
          <span id={`${id}-hint`} className="k-field__hint">
            {hint}
          </span>
        )}
      </span>
    </div>
  );
}

type AmountFieldProps = {
  label: ReactNode;
  currency: DisplayCurrency;
  hint?: ReactNode;
  defaultValue?: string;
  /** Show the settlement amount this entry becomes at the labelled demo rate. */
  showSettlement?: boolean;
  name?: string;
  onValid?: (minor: bigint | null) => void;
  /** Show validation immediately (for example when restoring a saved draft). */
  validateOnMount?: boolean;
};

export type AmountCheck = { ok: true; minor: bigint } | { ok: false; message: string };

/** Validates a typed display-currency amount with the shared strict parser (`1,50` is refused). */
export function checkAmount(text: string): AmountCheck {
  try {
    return { ok: true, minor: parseMinor(text) };
  } catch (e) {
    return { ok: false, message: amountErrorMessage(e instanceof KeoError ? e.code : '') };
  }
}

/**
 * Financial amount input. Text input with a decimal keypad (never type="number", which drops
 * grouping and accepts exponents). Errors appear after the field is left, then update live.
 */
export function AmountField({
  label,
  currency,
  hint,
  defaultValue = '',
  showSettlement = false,
  name,
  onValid,
  validateOnMount = false,
}: AmountFieldProps) {
  const [text, setText] = useState(defaultValue);
  const [touched, setTouched] = useState(validateOnMount);
  const result = text.trim() === '' ? null : checkAmount(text);
  const error =
    touched && text.trim() === ''
      ? 'Enter an amount.'
      : result?.ok === false
        ? touched
          ? result.message
          : null
        : null;
  const preview =
    result?.ok === true
      ? {
          display: formatMinor(result.minor, currency),
          settlement: showSettlement
            ? settlementText(
                contributionBaseFromEntered(
                  result.minor,
                  demoRate(currency, WEDDING_CAPTURED_AT),
                  CIRCLE_TESTNET_USDC.decimals,
                ),
                CIRCLE_TESTNET_USDC,
              )
            : null,
        }
      : null;

  return (
    <FieldShell label={label} hint={hint} error={error}>
      {({ id, describedBy, invalid }) => (
        <>
          <span className={`k-amount${invalid ? ' k-amount--invalid' : ''}`}>
            <span className="k-amount__symbol" aria-hidden>
              {CURRENCY_SYMBOL[currency]}
            </span>
            <input
              id={id}
              name={name}
              className="k-input k-amount__input k-num"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              placeholder="0"
              value={text}
              aria-describedby={[describedBy, `${id}-preview`].filter(Boolean).join(' ')}
              aria-invalid={invalid || undefined}
              onChange={(e) => {
                setText(e.target.value);
                const r = e.target.value.trim() === '' ? null : checkAmount(e.target.value);
                onValid?.(r?.ok ? r.minor : null);
              }}
              onBlur={() => setTouched(true)}
            />
            <span className="k-amount__code">{currency}</span>
          </span>
          <p id={`${id}-preview`} className="k-amount__preview k-num" aria-live="polite">
            {preview
              ? preview.settlement
                ? `${preview.display} is about ${preview.settlement} at the demo rate.`
                : preview.display
              : ''}
          </p>
        </>
      )}
    </FieldShell>
  );
}
