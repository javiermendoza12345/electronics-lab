import { BookOpen, FolderOpen } from 'lucide-react';
import type { ReactNode } from 'react';
import { academyHref, dashboardHref } from '../app/router';
import { BrandMark } from './BrandMark';
import { ThemeToggle } from './ThemeToggle';

type Section = 'projects' | 'academy';

/** Cabecera común del panel principal y de la Academia: marca, secciones y tema. */
export function AppHeader({ section, children }: { readonly section: Section; readonly children?: ReactNode }) {
  const link = (s: Section, href: string, label: string, icon: ReactNode) => (
    <a
      href={href}
      aria-current={section === s ? 'page' : undefined}
      className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
        section === s ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
      }`}
    >
      {icon}
      {label}
    </a>
  );
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-surface/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
        <a href={dashboardHref} className="flex items-center gap-2 font-semibold text-slate-900" aria-label="Electronics Lab: inicio">
          <BrandMark />
          <span className="hidden sm:inline">Electronics Lab</span>
        </a>
        <nav aria-label="Secciones" className="flex items-center gap-1">
          {link('projects', dashboardHref, 'Proyectos', <FolderOpen size={16} />)}
          {link('academy', academyHref, 'Academia', <BookOpen size={16} />)}
        </nav>
        <div className="flex-1" />
        {children}
        <ThemeToggle />
      </div>
    </header>
  );
}
