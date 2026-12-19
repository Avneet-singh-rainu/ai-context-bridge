import type { ReactNode } from 'react';

/**
 * The toolbar at the top of each view: the window's drag region, with the view title, a
 * one-line summary, and the view's actions on the right.
 */
export function Toolbar({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="toolbar">
      <div className="toolbar-heading">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="toolbar-actions">{children}</div>
    </header>
  );
}
