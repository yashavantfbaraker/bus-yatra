import { type User } from 'firebase/auth';
import { Contrast, LogOut, Moon, Sun, Type, X } from 'lucide-react';
import type { SupportedLanguage } from '../../server/types.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  darkMode: boolean;
  onToggleDark: () => void;
  largeText: boolean;
  onToggleLargeText: () => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
  language: SupportedLanguage;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  locationConsent: boolean;
  onRevokeLocation: () => void;
  authError: string;
}

export function AuthModal({
  open,
  onClose,
  user,
  onSignIn,
  onSignOut,
  darkMode,
  onToggleDark,
  largeText,
  onToggleLargeText,
  highContrast,
  onToggleHighContrast,
  language,
  onChangeLanguage,
  locationConsent,
  onRevokeLocation,
  authError,
}: AuthModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Account and accessibility settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-6 space-y-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#0F172A] dark:text-[#E8EFF5] font-display">
            Account & Accessibility
          </h2>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg hover:bg-[#EFF2F5] dark:hover:bg-[#172430]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Auth Section */}
        <div className="space-y-3 pb-4 border-b border-[#DCE3EA] dark:border-[#233342]">
          {user ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#0F172A] dark:text-[#E8EFF5] truncate">
                  {user.displayName || 'Commuter'}
                </div>
                <div className="text-xs text-[#526171] dark:text-[#93A6B8] truncate">
                  {user.email}
                </div>
              </div>
              <button
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE3EA] dark:border-[#233342] text-xs font-medium text-[#B91C1C] dark:text-red-400"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-[#526171] dark:text-[#93A6B8]">
                Sign in with Google to sync favourites, saved journeys, complaints, and cloud profiles securely.
              </p>
              <button
                onClick={onSignIn}
                className="w-full py-2.5 rounded-lg bg-[#0F3D5E] hover:bg-[#0A2D47] dark:bg-[#59A9E6] dark:text-[#0B1218] text-white text-sm font-semibold transition-colors"
              >
                Continue with Google
              </button>
            </div>
          )}
          {authError && (
            <p className="text-xs text-[#B91C1C] dark:text-red-400">{authError}</p>
          )}
        </div>

        {/* Language */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-[#0F172A] dark:text-[#E8EFF5]">Language</div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['en', 'English'],
                ['kn', 'ಕನ್ನಡ'],
                ['hi', 'हिन्दी'],
              ] as const
            ).map(([code, label]) => (
              <button
                key={code}
                onClick={() => onChangeLanguage(code)}
                className={`py-2 rounded-lg text-xs font-medium border transition-colors ${
                  language === code
                    ? 'bg-[#0F3D5E] text-white border-[#0F3D5E] dark:bg-[#59A9E6] dark:text-[#0B1218]'
                    : 'border-[#DCE3EA] dark:border-[#233342] text-[#0F172A] dark:text-[#E8EFF5]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Accessibility & Theme */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
            Display & Accessibility
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              onClick={onToggleDark}
              className="flex flex-col items-center gap-1 py-2.5 px-2 rounded-lg border border-[#DCE3EA] dark:border-[#233342] text-xs hover:bg-[#EFF2F5] dark:hover:bg-[#172430]"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span>{darkMode ? 'Light' : 'Dark'}</span>
            </button>
            <button
              onClick={onToggleLargeText}
              className={`flex flex-col items-center gap-1 py-2.5 px-2 rounded-lg border text-xs ${
                largeText
                  ? 'border-[#0F3D5E] bg-[#0F3D5E]/10 dark:border-[#59A9E6]'
                  : 'border-[#DCE3EA] dark:border-[#233342]'
              }`}
            >
              <Type className="w-4 h-4" />
              <span>Large Text</span>
            </button>
            <button
              onClick={onToggleHighContrast}
              className={`flex flex-col items-center gap-1 py-2.5 px-2 rounded-lg border text-xs ${
                highContrast
                  ? 'border-[#0F3D5E] bg-[#0F3D5E]/10 dark:border-[#59A9E6]'
                  : 'border-[#DCE3EA] dark:border-[#233342]'
              }`}
            >
              <Contrast className="w-4 h-4" />
              <span>Contrast</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#DCE3EA] dark:border-[#233342]">
          <PWAInstallButton />
          {locationConsent && (
            <button
              onClick={onRevokeLocation}
              className="text-xs text-[#B91C1C] dark:text-red-400 underline"
            >
              Revoke Location Consent
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
