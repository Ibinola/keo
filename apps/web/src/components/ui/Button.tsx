import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Spinner } from './States';

/**
 * primary: the one next step, always green. secondary: any other action, white with a border.
 * ghost: a quiet way out. destructive: cannot be undone. Amber is for warnings, never a button.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';
export type ButtonSize = 'md' | 'sm';

interface Common {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  iconEnd?: LucideIcon;
  block?: boolean;
}

export function buttonClass({
  variant = 'primary',
  size = 'md',
  block = false,
  extra,
}: Common & { extra?: string | undefined }): string {
  return ['k-btn', `k-btn--${variant}`, `k-btn--${size}`, block && 'k-btn--block', extra]
    .filter(Boolean)
    .join(' ');
}

function Inner({
  icon: Icon,
  iconEnd: IconEnd,
  children,
}: Pick<Common, 'icon' | 'iconEnd'> & { children: ReactNode }) {
  return (
    <>
      {Icon && <Icon aria-hidden size={18} strokeWidth={2} />}
      <span className="k-btn__label">{children}</span>
      {IconEnd && <IconEnd aria-hidden size={18} strokeWidth={2} />}
    </>
  );
}

type ButtonProps = Common &
  ComponentProps<'button'> & {
    /**
     * Shows a spinner, keeps focus (aria-disabled, not disabled) and drops the click handler so a
     * repeat press does nothing. Forms must also ignore submits while their request is in flight.
     */
    loading?: boolean;
    loadingLabel?: string;
  };

export function Button({
  variant,
  size,
  icon,
  iconEnd,
  block,
  loading = false,
  loadingLabel = 'Please wait',
  className,
  children,
  type = 'button',
  onClick,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass({ variant, size, block, extra: className })}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={loading ? undefined : onClick}
      {...rest}
    >
      {loading ? (
        <>
          <Spinner size={18} />
          <span className="k-btn__label">{loadingLabel}</span>
        </>
      ) : (
        <Inner icon={icon} iconEnd={iconEnd}>
          {children}
        </Inner>
      )}
    </button>
  );
}

type LinkButtonProps = Common & ComponentProps<typeof Link>;

export function LinkButton({
  variant,
  size,
  icon,
  iconEnd,
  block,
  className,
  children,
  ...rest
}: LinkButtonProps) {
  return (
    <Link className={buttonClass({ variant, size, block, extra: className })} {...rest}>
      <Inner icon={icon} iconEnd={iconEnd}>
        {children}
      </Inner>
    </Link>
  );
}

type IconButtonProps = Omit<ComponentProps<'button'>, 'children'> & {
  icon: LucideIcon;
  /** Required accessible name; also shown as a tooltip. */
  label: string;
  variant?: 'ghost' | 'secondary';
};

export function IconButton({
  icon: Icon,
  label,
  variant = 'ghost',
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={['k-icon-btn', `k-icon-btn--${variant}`, className].filter(Boolean).join(' ')}
      {...rest}
    >
      <Icon aria-hidden size={20} strokeWidth={2} />
    </button>
  );
}
