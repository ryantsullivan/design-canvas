import type { ComponentProps } from 'react';
import { icons, type IconName } from './icons.generated';
import { cx } from './lib';

export type { IconName };

export interface IconProps extends Omit<ComponentProps<'svg'>, 'name'> {
  /** Which icon to draw, from the kit's icons folder. */
  name: IconName;
  /** @default "md" */
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Says what the icon means when nothing beside it does. Leave it out for decoration. */
  label?: string;
}

/** One of the kit's icons, in the color of the text around it. */
export function Icon({ name, size = 'md', label, className, ...rest }: IconProps) {
  const drawing = icons[name] as string | undefined;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('k-icon', `k-icon-${size}`, className)}
      data-icon={name}
      data-missing={drawing === undefined ? name : undefined}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      {...rest}
      // The drawings are the kit's own files, read when the kit was built.
      dangerouslySetInnerHTML={{
        __html:
          drawing ?? '<rect x="3" y="3" width="18" height="18" rx="2" stroke-dasharray="3 3"/>',
      }}
    />
  );
}
