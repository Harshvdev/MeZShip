"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Settings,
  LogOut,
  Clock,
  MapPin,
  SlidersHorizontal,
  Menu,
  X,
} from "lucide-react";
import type { UserProfile } from "@/hooks/useAuth";
import { Logo } from "@/components/common/Logo";
import { ThemeToggle } from "@/components/common/ThemeToggle";

interface NavbarProps {
  profile: UserProfile | null;
  onOpenSettings?: () => void;
  onOpenLocation?: () => void;
  onOpenLogs?: () => void;
  onSignOut?: () => void;
  onHomeClick?: () => void;
  onlineCount?: number;
  loading?: boolean;
  chatState?: "IDLE" | "SEARCHING" | "MATCHED" | "PARTNER_SKIPPED" | "ERROR";
}

const NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/how-it-works", label: "How It Works" },
  { href: "/safety", label: "Safety" },
  { href: "/about", label: "About" },
];

export function Navbar({
  profile,
  onOpenSettings,
  onOpenLocation,
  onOpenLogs,
  onSignOut,
  onHomeClick,
  onlineCount = 0,
  loading = false,
  chatState,
}: NavbarProps) {
  const pathname = usePathname();
  const [showMenu, setShowMenu] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDialogElement>(null);

  // Close desktop profile dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setShowMenu(false);
      }
    }
    if (showMenu) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [showMenu]);

  // Sync mobile drawer dialog
  const openDrawer = () => {
    setDrawerOpen(true);
    drawerRef.current?.showModal();
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    drawerRef.current?.close();
  };

  const statusPill =
    chatState === "MATCHED"
      ? "Connected"
      : chatState === "SEARCHING"
      ? "Matching..."
      : null;

  return (
    <header
      className={`w-full border-b border-line bg-surface/90 backdrop-blur-md sticky top-0 z-40 shrink-0 ${
        chatState === "MATCHED" ? "max-lg:[@media(max-height:540px)]:hidden" : ""
      }`}
    >
      <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
        {/* Left: Brand (existing Logo preserved) */}
        <Link
          href="/"
          onClick={() => onHomeClick?.()}
          className="flex items-center gap-2 sm:gap-2.5 group shrink-0"
        >
          <div className="w-8 h-8 rounded-lg bg-surface-raised border border-signal/25 flex items-center justify-center text-signal group-hover:border-signal group-hover:shadow-[0_0_12px_var(--signal-shadow)] transition-all shadow-xs">
            <Logo size={22} className="group-hover:scale-105 transition-transform" />
          </div>
          <span className="font-display text-base sm:text-lg font-bold tracking-tight text-paper group-hover:text-signal transition-colors">
            MeZShip
          </span>
        </Link>

        {/* Center: Primary Navigation (Desktop) */}
        <nav aria-label="Primary" className="hidden md:flex items-center gap-1">
          {NAV_LINKS.map((link) => {
            const isActive =
              link.href === "/"
                ? pathname === "/" || pathname === "/home"
                : pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => {
                  if (link.href === "/") onHomeClick?.();
                }}
                aria-current={isActive ? "page" : undefined}
                className={`px-3.5 py-1.5 rounded-full text-sm font-body transition-colors whitespace-nowrap ${
                  isActive
                    ? "bg-signal/12 text-signal border border-signal/20 font-semibold"
                    : "text-ash hover:text-paper hover:bg-surface-raised/70 border border-transparent font-medium"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: Online Count, Status Pill, Theme Toggle, Profile/Connect, Mobile Menu */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Live Online Users Pill (always visible) */}
          <div
            className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-surface-raised border border-line text-[11px] sm:text-xs font-mono text-ash"
            title={`${onlineCount} users online`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-signal animate-pulse shrink-0" />
            <span className="text-paper font-semibold">{onlineCount}</span>
            <span className="hidden sm:inline">online</span>
          </div>

          {/* Active Matching / Connected Pill */}
          {statusPill && (
            <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-0.5 sm:py-1 rounded-full bg-signal/12 border border-signal/25 text-[11px] sm:text-xs font-display font-semibold text-signal">
              <span className="w-1.5 h-1.5 rounded-full bg-signal animate-pulse shrink-0" />
              <span>{statusPill}</span>
            </div>
          )}

          {/* Theme Toggle (Desktop inline; mobile inside drawer for cleaner top bar) */}
          <div className="hidden md:flex">
            <ThemeToggle className="rounded-xl" />
          </div>

          {/* Desktop Account / Connect */}
          <div className="hidden md:flex items-center">
            {profile ? (
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setShowMenu(!showMenu)}
                  aria-expanded={showMenu}
                  aria-haspopup="true"
                  className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-surface-raised hover:bg-surface border border-line hover:border-line-bright transition-colors text-xs text-paper group"
                >
                  <span className="font-mono text-xs font-medium text-paper max-w-[130px] truncate">
                    {profile.display_name}
                  </span>
                  <SlidersHorizontal className="w-3.5 h-3.5 text-ash group-hover:text-signal transition-colors shrink-0" />
                </button>

                {showMenu && (
                  <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl surface-card p-1.5 z-50 animate-fade-in">
                    <div className="px-3 py-2 border-b border-line mb-1">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-ash">
                        Your Callsign
                      </div>
                      <div className="font-mono text-xs font-semibold text-signal truncate mt-0.5">
                        {profile.display_name}
                      </div>
                    </div>

                    {onOpenLocation && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMenu(false);
                          onOpenLocation();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-medium text-ash hover:text-paper hover:bg-surface-raised transition-colors"
                      >
                        <MapPin className="w-3.5 h-3.5 text-signal" />
                        <span>Location & Radius</span>
                      </button>
                    )}

                    {onOpenSettings && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMenu(false);
                          onOpenSettings();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-medium text-ash hover:text-paper hover:bg-surface-raised transition-colors"
                      >
                        <Settings className="w-3.5 h-3.5 text-signal" />
                        <span>Callsign & Settings</span>
                      </button>
                    )}

                    {onOpenLogs && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMenu(false);
                          onOpenLogs();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-medium text-ash hover:text-paper hover:bg-surface-raised transition-colors"
                      >
                        <Clock className="w-3.5 h-3.5 text-signal" />
                        <span>Recent Connections</span>
                      </button>
                    )}

                    {onSignOut && (
                      <>
                        <div className="my-1 border-t border-line" />
                        <button
                          type="button"
                          onClick={() => {
                            setShowMenu(false);
                            onSignOut();
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-medium text-alert hover:bg-alert/10 transition-colors"
                        >
                          <LogOut className="w-3.5 h-3.5 text-alert" />
                          <span>Disconnect Identity</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ) : loading ? (
              <div className="h-8 w-24 rounded-xl bg-surface-raised border border-line animate-pulse" />
            ) : (
              <Link
                href="/auth"
                className="px-4 py-2 text-xs sm:text-sm font-display font-semibold rounded-xl bg-signal text-on-signal hover:bg-signal/90 transition-colors shadow-xs"
              >
                Connect
              </Link>
            )}
          </div>

          {/* Mobile Hamburger Menu Button */}
          <button
            type="button"
            onClick={openDrawer}
            aria-label="Open navigation menu"
            aria-expanded={drawerOpen}
            aria-controls="mobile-nav-drawer"
            className="md:hidden p-2 rounded-xl bg-surface hover:bg-surface-raised border border-line text-paper transition-colors"
          >
            <Menu className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer (<dialog>) */}
      <dialog
        ref={drawerRef}
        id="mobile-nav-drawer"
        aria-label="Navigation menu"
        onCancel={() => setDrawerOpen(false)}
        onClick={(e) => {
          if (e.target === drawerRef.current) {
            closeDrawer();
          }
        }}
        className="nav-drawer"
      >
        <div className="flex flex-col h-full p-4">
          <div className="flex items-center justify-between pb-3 border-b border-line">
            <div className="flex items-center gap-2">
              <Logo size={20} />
              <span className="font-display font-bold text-base text-paper">MeZShip</span>
            </div>
            <button
              type="button"
              autoFocus
              onClick={closeDrawer}
              aria-label="Close navigation menu"
              className="p-1.5 rounded-lg text-ash hover:text-paper hover:bg-surface-raised transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav aria-label="Mobile" className="py-4 space-y-1">
            {NAV_LINKS.map((link) => {
              const isActive =
                link.href === "/"
                  ? pathname === "/" || pathname === "/home"
                  : pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => {
                    if (link.href === "/") onHomeClick?.();
                    closeDrawer();
                  }}
                  aria-current={isActive ? "page" : undefined}
                  className={`block px-3.5 py-2.5 rounded-xl text-sm font-body transition-colors ${
                    isActive
                      ? "bg-signal/12 text-signal border border-signal/20 font-semibold"
                      : "text-ash hover:text-paper hover:bg-surface-raised border border-transparent font-medium"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <div className="mt-auto pt-4 border-t border-line space-y-2.5">
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-surface-raised border border-line">
              <span className="font-mono text-xs text-ash">Appearance</span>
              <ThemeToggle className="rounded-lg" />
            </div>

            {profile ? (
              <>
                <div className="px-3 py-2 rounded-xl bg-surface-raised border border-line">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-ash">
                    Your Callsign
                  </div>
                  <div className="font-mono text-xs font-semibold text-signal truncate mt-0.5">
                    {profile.display_name}
                  </div>
                </div>

                {onOpenLocation && (
                  <button
                    type="button"
                    onClick={() => {
                      closeDrawer();
                      onOpenLocation();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-medium text-paper hover:bg-surface-raised transition-colors"
                  >
                    <MapPin className="w-4 h-4 text-signal" />
                    <span>Location & Radius</span>
                  </button>
                )}

                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      closeDrawer();
                      onOpenSettings();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-medium text-paper hover:bg-surface-raised transition-colors"
                  >
                    <Settings className="w-4 h-4 text-signal" />
                    <span>Callsign & Settings</span>
                  </button>
                )}

                {onOpenLogs && (
                  <button
                    type="button"
                    onClick={() => {
                      closeDrawer();
                      onOpenLogs();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-medium text-paper hover:bg-surface-raised transition-colors"
                  >
                    <Clock className="w-4 h-4 text-signal" />
                    <span>Recent Connections</span>
                  </button>
                )}

                {onSignOut && (
                  <button
                    type="button"
                    onClick={() => {
                      closeDrawer();
                      onSignOut();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-medium text-alert hover:bg-alert/10 transition-colors"
                  >
                    <LogOut className="w-4 h-4 text-alert" />
                    <span>Disconnect Identity</span>
                  </button>
                )}
              </>
            ) : (
              <Link
                href="/auth"
                onClick={closeDrawer}
                className="btn-ptt w-full py-3 px-4 rounded-xl font-display font-semibold text-sm flex items-center justify-center"
              >
                Connect
              </Link>
            )}
          </div>
        </div>
      </dialog>
    </header>
  );
}
