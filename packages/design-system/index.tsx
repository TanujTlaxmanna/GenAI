import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function Button({ tone = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'primary' | 'secondary' | 'danger';
}) {
  return <button {...props} className={`button button-${tone} ${className}`} />;
}

export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <p className={error ? 'notice notice-error' : 'notice'} role={error ? 'alert' : 'status'}>{children}</p>;
}
