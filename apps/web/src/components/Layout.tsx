import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { FileVideo, Search } from 'lucide-react';
import { SpotlightSearch } from './SpotlightSearch';

const mono = { fontFamily: 'var(--font-mono)' } as const;

const navItems = [
  { to: '/', label: 'Biblioteca', icon: FileVideo },
] as const;

export function Layout() {
  const [spotlightOpen, setSpotlightOpen] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setSpotlightOpen(true);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex min-h-full flex-col">
      {/* Top navigation */}
      <header
        className="sticky top-0 z-40 flex h-12 items-center gap-6 px-6"
        style={{
          background: 'rgba(14,14,17,0.85)',
          backdropFilter: 'blur(12px)',
          borderBottom: '1px solid var(--color-border)',
        }}
      >
        {/* Logo */}
        <div className="flex shrink-0 items-center gap-2">
          <span
            className="flex h-6 w-6 items-center justify-center rounded text-[10px] font-bold tracking-wider"
            style={{ background: 'var(--color-amber-muted)', color: 'var(--color-amber)', ...mono }}
          >
            VL
          </span>
          <span
            className="text-base font-bold"
            style={{ fontFamily: 'var(--font-display)', color: 'var(--color-text)' }}
          >
            Vidlore
          </span>
        </div>

        {/* Divider */}
        <div className="h-4 w-px shrink-0" style={{ background: 'var(--color-border)' }} />

        {/* Nav links */}
        <nav className="flex items-center gap-0.5">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors hover:text-[--color-text]"
              style={({ isActive }) => ({
                color: isActive ? 'var(--color-amber)' : 'var(--color-text-muted)',
                background: isActive ? 'var(--color-amber-muted)' : 'transparent',
              })}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Search trigger */}
        <button
          onClick={() => setSpotlightOpen(true)}
          className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm transition-all"
          style={{
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text-muted)',
          }}
          onMouseEnter={e => {
            e.currentTarget.style.borderColor = 'var(--color-amber)';
            e.currentTarget.style.color = 'var(--color-text)';
          }}
          onMouseLeave={e => {
            e.currentTarget.style.borderColor = 'var(--color-border)';
            e.currentTarget.style.color = 'var(--color-text-muted)';
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">Buscar…</span>
          <kbd
            className="hidden rounded px-1.5 py-0.5 text-[10px] sm:inline"
            style={{ ...mono, background: 'var(--color-surface-hi)', color: 'var(--color-text-dim)', border: '1px solid var(--color-border)' }}
          >
            ⌘K
          </kbd>
        </button>

        {/* Version */}
        <span className="hidden text-[10px] uppercase tracking-widest md:inline" style={{ ...mono, color: 'var(--color-text-dim)' }}>
          v0.1.0
        </span>
      </header>

      {/* Page content */}
      <main className="flex-1 min-w-0" style={{ background: 'var(--color-bg)' }}>
        <div className="mx-auto max-w-6xl px-6 py-8">
          <Outlet />
        </div>
      </main>

      {/* Spotlight overlay */}
      {spotlightOpen && <SpotlightSearch onClose={() => setSpotlightOpen(false)} />}
    </div>
  );
}
