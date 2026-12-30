'use client';

import { useEffect, useState } from 'react';
import { themeStorageKey, type Theme } from '../lib/theme';

function savedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(themeStorageKey);
    if (value === 'light' || value === 'dark') return value;
  } catch {}
  return null;
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>();
  useEffect(() => {
    const preference = matchMedia('(prefers-color-scheme: dark)');
    function sync() {
      const next = savedTheme() ?? (preference.matches ? 'dark' : 'light');
      document.documentElement.dataset.theme = next;
      setTheme(next);
    }
    function storageChanged(event: StorageEvent) {
      if (!event.key || event.key === themeStorageKey) sync();
    }
    sync();
    preference.addEventListener('change', sync);
    window.addEventListener('storage', storageChanged);
    return () => {
      preference.removeEventListener('change', sync);
      window.removeEventListener('storage', storageChanged);
    };
  }, []);

  const dark = theme === 'dark';
  function toggle() {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(themeStorageKey, next); } catch {}
    setTheme(next);
  }
  return <button type="button" className="theme-toggle" disabled={!theme} onClick={toggle}
    aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>
    <span aria-hidden="true" className={'theme-icon ' + (dark ? 'theme-sun' : 'theme-moon')} />
    <span className="theme-label">{dark ? 'Light' : 'Dark'}</span>
  </button>;
}
