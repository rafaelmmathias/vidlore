import { NavLink, Outlet } from 'react-router';
import { FileVideo, Search, Sparkles } from 'lucide-react';

const navItems = [
  { to: '/', label: 'Biblioteca', icon: FileVideo },
  { to: '/search', label: 'Buscar', icon: Search },
] as const;

export function Layout() {
  return (
    <div className="flex min-h-full">
      <aside className="hidden w-60 flex-col border-r border-slate-200 bg-white px-4 py-6 md:flex">
        <div className="mb-8 flex items-center gap-2 px-2">
          <Sparkles className="h-6 w-6 text-indigo-600" />
          <span className="text-lg font-semibold tracking-tight">Vidlore</span>
        </div>
        <nav className="flex flex-col gap-1">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                [
                  'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition',
                  isActive
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                ].join(' ')
              }
            >
              <Icon className="h-4 w-4" />
              {label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-6xl px-6 py-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
