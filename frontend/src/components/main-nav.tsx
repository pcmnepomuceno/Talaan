"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { getInboxCount, refreshInboxCount, subscribeInboxCount } from "../lib/inbox-count";
import { Icon, type IconName } from "./icon";
import { LogoLink } from "./logo";

const items: { href: string; label: string; icon: "table_chart" | "event" | "inbox" | "manage_accounts" }[] = [
  { href: "/applications", label: "Applications", icon: "table_chart" },
  { href: "/interviews", label: "Interviews", icon: "event" },
  { href: "/inbox", label: "Inbox", icon: "inbox" },
  { href: "/account", label: "Account", icon: "manage_accounts" },
];

const isActive = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

// DESIGN 6.7 and 7. One <nav>, restyled per breakpoint: bottom bar (under 768), 88px rail (768),
// 240px ink side nav with the logo (1280). On the ink nav the tint pill is nearly invisible in dark,
// so the active item gets a lighter fill (15% bar-text) and a 3px left marker instead.
// The Inbox badge: hidden while unknown or 0, "99+" above 99. The link's name carries the number.
export function MainNav() {
  const path = usePathname();
  const pending = useSyncExternalStore(subscribeInboxCount, getInboxCount, () => null);
  useEffect(() => void refreshInboxCount(), []);
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 flex h-16 max-md:box-content border-t border-border-subtle bg-surface-card pb-[env(safe-area-inset-bottom)] md:inset-y-0 md:right-auto md:h-auto md:w-22 md:flex-col md:border-t-0 md:border-r md:pb-0 xl:w-60 xl:border-r-0 xl:bg-bar-bg xl:px-5 xl:pt-6"
    >
      <div className="mb-8 hidden xl:block">
        <LogoLink variant="on-ink" />
      </div>
      <ul className="flex flex-1 md:w-full md:flex-none md:flex-col md:items-center md:gap-2 md:px-1 md:pt-3 xl:items-stretch xl:px-0 xl:pt-0">
        {items.map(({ href, label, icon }) => {
          const active = isActive(path, href);
          const name: IconName = active ? `${icon}_fill` : icon;
          const badge = href === "/inbox" && pending ? pending : 0;
          return (
            <li key={href} className="flex min-w-0 flex-1 items-center justify-center md:w-full md:flex-none xl:block">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                aria-label={badge ? `${label}, ${badge} to review` : undefined}
                className={`relative flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-full px-2 py-1.5 text-caption md:w-full md:px-0 xl:w-auto xl:flex-row xl:justify-start xl:gap-3 xl:px-4 xl:py-2.5 ${
                  active
                    ? "bg-primary-tint text-primary xl:bg-bar-text/15 xl:text-bar-text xl:before:absolute xl:before:inset-y-2 xl:before:left-0 xl:before:w-[3px] xl:before:rounded-full xl:before:bg-bar-text xl:before:content-['']"
                    : "text-text-secondary xl:text-bar-text"
                }`}
              >
                <Icon name={name} />
                <span className={`md:tracking-tight xl:tracking-normal ${active ? "text-caption-bold" : ""}`}>{label}</span>
                {/* Under xl: on the icon's top-right corner (the icon is centred at the top). From xl: after the label. */}
                {badge > 0 && (
                  <span
                    aria-hidden
                    className="absolute top-0 left-1/2 ml-1 flex h-5 min-w-5 items-center justify-center rounded-xs bg-primary px-1 text-caption-bold tabular-nums text-text-inverse xl:static xl:ml-auto xl:bg-bar-text xl:text-bar-bg"
                  >
                    {badge > 99 ? "99+" : badge}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
