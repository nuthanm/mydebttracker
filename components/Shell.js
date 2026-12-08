'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import Toaster from './Toast';
import ConfirmDialog from './ConfirmDialog';
import Icon, { BrandMark } from './Icon';
import ThemeToggle from './ThemeToggle';
import PrivacyToggle from './PrivacyToggle';

const NAV_ITEMS = [
  { key: 'home',     label: 'Home',     href: '/home',                     icon: 'home' },
  { key: 'debts',    label: 'Debts',    href: '/debts',                    icon: 'list' },
  { key: 'account',  label: 'Account',  href: '/account',                  icon: 'user' },
  { key: 'security', label: 'Security', href: '/account/security-activity', icon: 'shield' },
];

const NAV_ORDER_KEY = 'mdt-nav-order';
const SIDEBAR_COLLAPSED_KEY = 'mdt-sidebar-collapsed';

function readStorage(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeStorage(key, value) {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

function loadNavOrder() {
  const saved = readStorage(NAV_ORDER_KEY);
  if (!saved) return NAV_ITEMS;
  try {
    const keys = JSON.parse(saved);
    if (!Array.isArray(keys)) return NAV_ITEMS;
    const map = new Map(NAV_ITEMS.map((item) => [item.key, item]));
    const ordered = keys.map((key) => map.get(key)).filter(Boolean);
    for (const item of NAV_ITEMS) {
      if (!keys.includes(item.key)) ordered.push(item);
    }
    return ordered;
  } catch {
    return NAV_ITEMS;
  }
}

function isActive(item, pathname) {
  if (item.key === 'account') return pathname === '/account';
  if (item.key === 'debts') return pathname === '/debts' || (pathname.startsWith('/debts/') && pathname !== '/debts/new');
  return pathname.startsWith(item.href);
}

function DragHandle() {
  return (
    <span
      draggable
      onDragStart={(e) => {
        e.stopPropagation();
        const row = e.currentTarget.closest('[data-nav-key]');
        if (!row) return;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', row.dataset.navKey);
        row.classList.add('opacity-40');
      }}
      onDragEnd={(e) => {
        e.currentTarget.closest('[data-nav-key]')?.classList.remove('opacity-40');
      }}
      className="absolute -left-3 top-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing text-ink-mute/60 hover:text-ink-mute opacity-0 group-hover/nav:opacity-100 transition-opacity"
      title="Drag to reorder"
      aria-hidden="true"
    >
      <Icon name="grip" size={13} />
    </span>
  );
}

function initialsOf(name) {
  return (name || '?').split(' ').filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase() || '?';
}

export default function Shell({ children, user }) {
  const pathname = usePathname();
  const [navItems, setNavItems] = useState(NAV_ITEMS);
  const [collapsed, setCollapsed] = useState(false);
  const [dragOverKey, setDragOverKey] = useState(null);

  useEffect(() => {
    setNavItems(loadNavOrder());
    setCollapsed(readStorage(SIDEBAR_COLLAPSED_KEY) === 'true');
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      writeStorage(SIDEBAR_COLLAPSED_KEY, String(next));
      return next;
    });
  }, []);

  const reorderNav = useCallback((fromKey, toKey) => {
    if (fromKey === toKey) return;
    setNavItems((prev) => {
      const next = [...prev];
      const fromIdx = next.findIndex((item) => item.key === fromKey);
      const toIdx = next.findIndex((item) => item.key === toKey);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      writeStorage(NAV_ORDER_KEY, JSON.stringify(next.map((item) => item.key)));
      return next;
    });
  }, []);

  const initials = initialsOf(user?.name);
  const addActive = pathname === '/debts/new';

  return (
    <div className="min-h-screen md:flex">
      <Toaster />
      <ConfirmDialog />

      {/* ── Desktop sidebar ─────────────────────────────────────────── */}
      <aside
        className={`hidden md:flex md:flex-col md:sticky md:top-0 md:h-screen md:shrink-0 border-r border-edge bg-paper-raised transition-[width] duration-200 ${collapsed ? 'md:w-[4.5rem]' : 'md:w-64'}`}
        aria-label="Sidebar"
      >
        <div className={`flex items-center h-16 shrink-0 ${collapsed ? 'justify-center px-2' : 'px-5 justify-between'}`}>
          <Link href="/home" className="flex items-center gap-2.5 min-w-0" title="My Debt Tracker">
            <BrandMark size={32} />
            {!collapsed && <span className="font-semibold tracking-tight truncate">My Debt Tracker</span>}
          </Link>
        </div>

        <div className={`shrink-0 pb-3 ${collapsed ? 'px-3' : 'px-4'}`}>
          <Link
            href="/debts/new"
            title={collapsed ? 'Add debt' : undefined}
            aria-label="Add debt"
            className={`btn-primary w-full rounded-xl text-sm ${collapsed ? 'h-10 px-0' : 'h-10 px-4'} ${addActive ? 'ring-2 ring-mint-600/30' : ''}`}
          >
            <Icon name="plus" size={16} strokeWidth={2.2} />
            {!collapsed && 'Add debt'}
          </Link>
        </div>

        <nav className={`flex-1 overflow-y-auto pt-2 ${collapsed ? 'px-3' : 'px-4'}`} aria-label="Main navigation">
          {!collapsed && <p className="eyebrow px-3 mb-2">Menu</p>}
          {navItems.map((item) => {
            const active = isActive(item, pathname);
            const isDragOver = dragOverKey === item.key;
            return (
              <div
                key={item.key}
                data-nav-key={item.key}
                onDragOver={(e) => {
                  if (collapsed) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOverKey(item.key);
                }}
                onDragLeave={() => setDragOverKey(null)}
                onDrop={(e) => {
                  if (collapsed) return;
                  e.preventDefault();
                  setDragOverKey(null);
                  const fromKey = e.dataTransfer.getData('text/plain');
                  if (fromKey) reorderNav(fromKey, item.key);
                }}
                className={`group/nav relative mb-0.5 rounded-xl transition-colors ${isDragOver && !collapsed ? 'ring-2 ring-mint-600/30' : ''}`}
              >
                {!collapsed && <DragHandle />}
                <Link
                  href={item.href}
                  title={collapsed ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex items-center rounded-xl text-sm transition-colors ${
                    collapsed ? 'justify-center h-10' : 'gap-3 px-3 h-10'
                  } ${active
                    ? 'bg-paper-card text-ink font-semibold shadow-card ring-1 ring-edge'
                    : 'text-ink-soft hover:text-ink hover:bg-paper-tint'}`}
                >
                  {active && !collapsed && <span className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-mint-600" aria-hidden="true" />}
                  <Icon name={item.icon} size={18} className={active ? 'text-mint-600' : ''} />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              </div>
            );
          })}
        </nav>

        <div className={`shrink-0 border-t border-edge py-3 space-y-1 ${collapsed ? 'px-3' : 'px-4'}`}>
          <PrivacyToggle compact={collapsed} className="w-full" />
          <ThemeToggle compact={collapsed} className="w-full" />
          <Link
            href="/account"
            title={collapsed ? (user?.name || 'Account') : undefined}
            className={`flex items-center rounded-xl hover:bg-paper-tint transition-colors ${collapsed ? 'justify-center py-1.5' : 'gap-2.5 px-2 py-2'}`}
          >
            <span className="w-8 h-8 shrink-0 rounded-full bg-mint-50 text-mint-700 ring-1 ring-mint-600/20 flex items-center justify-center text-xs font-semibold">
              {initials}
            </span>
            {!collapsed && (
              <span className="min-w-0">
                <span className="block text-sm font-medium truncate">{user?.name || 'Your account'}</span>
                {user?.mobile && <span className="block text-[11px] text-ink-mute truncate">{user.mobile}</span>}
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={toggleCollapsed}
            className={`flex items-center w-full rounded-lg text-ink-mute hover:text-ink hover:bg-paper-tint transition ${collapsed ? 'justify-center h-9' : 'gap-2 px-2 h-9 text-xs'}`}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Icon name={collapsed ? 'chevron-right' : 'chevron-left'} size={16} />
            {!collapsed && <span>Collapse</span>}
          </button>
        </div>
      </aside>

      {/* ── Main column ─────────────────────────────────────────────── */}
      <main className="flex-1 flex flex-col min-w-0 min-h-screen">
        {/* Mobile header */}
        <header className="md:hidden sticky top-0 z-20 bg-paper/85 backdrop-blur-md border-b border-edge px-4 h-14 flex items-center justify-between">
          <Link href="/home" className="flex items-center gap-2">
            <BrandMark size={28} />
            <span className="text-sm font-semibold tracking-tight">My Debt Tracker</span>
          </Link>
          <div className="flex items-center gap-1">
            <PrivacyToggle compact />
            <ThemeToggle compact />
            <Link
              href="/account"
              aria-label="Account"
              className="w-8 h-8 rounded-full bg-mint-50 text-mint-700 ring-1 ring-mint-600/20 flex items-center justify-center text-[11px] font-semibold"
            >
              {initials}
            </Link>
          </div>
        </header>

        <div className="flex-1 anim-fade pb-28 md:pb-10">
          {children}
        </div>

        {/* Mobile bottom nav with a centred add button */}
        <nav
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-paper-card/95 backdrop-blur-md border-t border-edge safe-bottom"
          aria-label="Main navigation"
        >
          <div className="grid grid-cols-5 items-end px-2 pt-1.5 pb-1.5">
            {[NAV_ITEMS[0], NAV_ITEMS[1], null, NAV_ITEMS[3], NAV_ITEMS[2]].map((item) => {
              if (!item) {
                return (
                  <Link
                    key="add"
                    href="/debts/new"
                    aria-label="Add debt"
                    className="flex flex-col items-center gap-1 text-[10.5px] font-medium text-ink"
                  >
                    <span className="-mt-6 w-12 h-12 rounded-2xl bg-ink text-paper flex items-center justify-center shadow-lift ring-4 ring-paper">
                      <Icon name="plus" size={20} strokeWidth={2.2} />
                    </span>
                    Add
                  </Link>
                );
              }
              const active = isActive(item, pathname);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex flex-col items-center gap-1 py-1 text-[10.5px] ${active ? 'text-ink font-semibold' : 'text-ink-mute'}`}
                >
                  <span className={`w-10 h-7 rounded-full flex items-center justify-center transition ${active ? 'bg-mint-50 text-mint-700' : ''}`}>
                    <Icon name={item.icon} size={18} />
                  </span>
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      </main>
    </div>
  );
}
