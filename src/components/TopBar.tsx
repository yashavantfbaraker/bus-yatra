import type { User } from 'firebase/auth';
import type { SupportedLanguage } from '../../server/types.ts';
import { UI_STRINGS } from '../lib/i18n.ts';

export type AppTab = 'map' | 'plan' | 'tickets' | 'assistant' | 'safety' | 'consoles';

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  language: SupportedLanguage;
  user: User | null;
  onOpenAuth: () => void;
  unreadNotifications: number;
}

export function TopBar({
  activeTab,
  onSelectTab,
  language,
  user,
  onOpenAuth,
  unreadNotifications,
}: TopBarProps) {
  const s = UI_STRINGS[language];
  const links: Array<{ id: AppTab; label: string }> = [
    { id: 'map', label: s.navMap },
    { id: 'plan', label: s.navPlan },
    { id: 'tickets', label: s.navTickets },
    { id: 'assistant', label: s.navAssistant },
    { id: 'consoles', label: s.navConsoles },
  ];

  return (
    <header className="sticky top-0 z-40 h-14 flex items-center justify-between gap-8 px-4 lg:px-6 bg-white/95 dark:bg-[#111B24]/95 backdrop-blur border-b border-[#DCE3EA] dark:border-[#233342]">
      {/* Zone 1: Single text wordmark */}
      <button
        onClick={() => onSelectTab('map')}
        className="text-base font-bold tracking-tight text-[#0F3D5E] dark:text-[#E8EFF5] whitespace-nowrap shrink-0 font-display"
      >
        WHERE IS MY BUS?
      </button>

      {/* Zone 2: 5 clean single-line navigation links */}
      <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
        {links.map((link) => {
          const active = activeTab === link.id;
          return (
            <button
              key={link.id}
              onClick={() => onSelectTab(link.id)}
              className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'text-[#0F3D5E] dark:text-[#59A9E6]'
                  : 'text-[#526171] dark:text-[#93A6B8] hover:text-[#0F172A] dark:hover:text-[#E8EFF5]'
              }`}
            >
              {link.label}
              {active && (
                <span className="absolute -bottom-[17px] left-0 right-0 h-[2px] bg-[#0F3D5E] dark:bg-[#59A9E6]" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single primary action */}
      <div className="flex items-center shrink-0">
        <button
          onClick={onOpenAuth}
          className="px-4 py-2 rounded-lg bg-[#0F3D5E] hover:bg-[#0A2D47] dark:bg-[#59A9E6] dark:hover:bg-[#7BC0F2] text-white dark:text-[#0B1218] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
        >
          {user
            ? `${(user.displayName || 'Account').split(' ')[0]}${unreadNotifications > 0 ? ` (${unreadNotifications})` : ''}`
            : s.signIn}
        </button>
      </div>
    </header>
  );
}
