"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowUpRight,
  ArrowLeft,
  List,
  X,
  User as UserIcon,
  SignOut,
  Books,
  ShieldCheck,
  Receipt,
  Gear,
} from "@phosphor-icons/react";
import { BullMark } from "./bull-mark";
import { useAuth } from "./auth-provider";

import { ThemeToggle } from "./theme-toggle";
export { ThemeToggle };

export function Brand({
  footer = false,
  isLanding = false,
  compact = false,
}: {
  footer?: boolean;
  isLanding?: boolean;
  compact?: boolean;
}) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const height = footer ? 38 : isLanding || compact ? 30 : 34;
  return (
    <Link
      href={isAdmin ? "/admin" : "/"}
      className={`brand ${footer ? "brand-footer" : ""} ${isLanding ? "brand-landing" : ""}`}
      aria-label="indianXtrade home"
    >
      <BullMark className="brand-bull-mark" height={height} />
    </Link>
  );
}

function isWorkspacePath(pathname: string) {
  return (
    pathname === "/dashboard" ||
    pathname.startsWith("/dashboard/") ||
    pathname.startsWith("/learn/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/")
  );
}

export function PageBackLink() {
  const pathname = usePathname();
  if (pathname === "/" || isWorkspacePath(pathname)) return null;
  return (
    <div className="container page-back-navigation">
      <Link href="/" className="page-back-link">
        <ArrowLeft size={17} aria-hidden="true" />
        Back to home
      </Link>
    </div>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const isLanding = pathname === "/";
  const isCheckout = pathname === "/checkout" || pathname.startsWith("/checkout/");
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setProfileOpen(false);
  }
  const { user, clear } = useAuth();
  const signedIn = !!user;
  const role = user?.role ?? null;
  const [scrolled, setScrolled] = useState(false);
  const [heroIntroDone, setHeroIntroDone] = useState(false);
  const [menuClosing, setMenuClosing] = useState(false);
  const [menuOrigin, setMenuOrigin] = useState({ right: 24, top: 24 });
  const profileRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setProfileOpen(false);
    }
    if (profileOpen) {
      document.addEventListener("mousedown", onDocClick);
      document.addEventListener("keydown", onKeyDown);
      return () => {
        document.removeEventListener("mousedown", onDocClick);
        document.removeEventListener("keydown", onKeyDown);
      };
    }
  }, [profileOpen]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    const onStoryHeader = (event: Event) => {
      const detail = (event as CustomEvent<{ visible?: boolean }>).detail;
      setHeroIntroDone(Boolean(detail?.visible));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("hero-story-header", onStoryHeader);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("hero-story-header", onStoryHeader);
    };
  }, []);

  useEffect(() => {
    const close = () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setMenuClosing(false);
      setOpen(false);
    };
    window.addEventListener("popstate", close);
    return () => {
      window.removeEventListener("popstate", close);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (signedIn && role === "admin") {
      const isPreview =
        typeof window !== "undefined" &&
        new URLSearchParams(window.location.search).get("preview") === "1";
      if (
        !isPreview &&
        (pathname === "/" || pathname === "/courses" || pathname.startsWith("/courses/"))
      ) {
        router.replace("/admin");
      }
    }
  }, [signedIn, role, pathname, router]);

  async function logout() {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      clear();
      setProfileOpen(false);
      router.push("/login");
      router.refresh();
    } catch {
      router.push("/login");
    }
  }

  const navLinks =
    signedIn && role === "admin"
      ? [{ href: "/admin", label: "Admin workspace" }]
      : signedIn
        ? [{ href: "/dashboard", label: "My classroom" }]
        : [
            { href: isLanding ? "#courses" : "/#courses", label: "Courses" },
            { href: "/about", label: "About" },
            { href: "/contact", label: "Contact" },
          ];

  const isWorkspace = isWorkspacePath(pathname);

  if (isWorkspace) {
    return null;
  }

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      {isLanding && (
        <div
          className={`hero-floating-theme-wrap ${heroIntroDone ? "is-hidden" : ""}`}
          aria-hidden={heroIntroDone}
        >
          <ThemeToggle className="icon-button theme-toggle hero-floating-theme-toggle" size={18} />
        </div>
      )}
      <header
        className={`site-header ${isLanding ? "site-header-landing" : ""} ${isCheckout ? "site-header-checkout" : ""} ${scrolled ? "is-scrolled" : ""} ${heroIntroDone ? "is-ready" : ""}`}
      >
        <div className="container header-inner">
          <Brand isLanding={isLanding} compact />
          {!isCheckout && navLinks.length > 0 && (
            <nav className="desktop-nav" aria-label="Main navigation">
              {navLinks.map((link) =>
                link.href.startsWith("#") ? (
                  <a key={link.href} href={link.href}>
                    {link.label}
                  </a>
                ) : (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={pathname === link.href ? "page" : undefined}
                  >
                    {link.label}
                  </Link>
                ),
              )}
            </nav>
          )}
          <div className="header-actions">
            <ThemeToggle />
            {!isCheckout && !signedIn && (
              <Link href="/login" className="button button-secondary button-sm">
                Sign in
              </Link>
            )}
            {signedIn && user ? (
              <div className="profile-menu-container" ref={profileRef}>
                <button
                  type="button"
                  className="profile-avatar-button"
                  aria-label="Account details"
                  aria-expanded={profileOpen}
                  onClick={() => setProfileOpen((prev) => !prev)}
                >
                  {user.name?.trim().charAt(0).toUpperCase() ||
                    user.email?.trim().charAt(0).toUpperCase() || <UserIcon size={18} />}
                </button>
                {profileOpen && (
                  <div className="profile-dropdown-card" aria-label="Account options">
                    <div className="profile-dropdown-header">
                      <div className="profile-dropdown-avatar">
                        {user.name?.trim().charAt(0).toUpperCase() ||
                          user.email?.trim().charAt(0).toUpperCase() || <UserIcon size={20} />}
                      </div>
                      <div className="profile-dropdown-info">
                        <span className="profile-dropdown-name">{user.name || "User"}</span>
                        <span className="profile-dropdown-email">{user.email || ""}</span>
                        <span className="profile-dropdown-role">
                          {user.role === "admin"
                            ? "Administrator"
                            : user.role === "support"
                              ? "Support"
                              : "Student"}
                        </span>
                      </div>
                    </div>
                    <div className="profile-dropdown-links">
                      {user.role === "admin" ? (
                        <>
                          <Link
                            href="/admin"
                            className="profile-dropdown-item"
                            onClick={() => setProfileOpen(false)}
                          >
                            <Gear size={17} /> Admin workspace
                          </Link>
                          <Link
                            href="/admin/security"
                            className="profile-dropdown-item"
                            onClick={() => setProfileOpen(false)}
                          >
                            <ShieldCheck size={17} /> Team security
                          </Link>
                        </>
                      ) : (
                        <>
                          <Link
                            href="/dashboard"
                            className="profile-dropdown-item"
                            onClick={() => setProfileOpen(false)}
                          >
                            <Books size={17} /> My courses
                          </Link>
                          <Link
                            href="/dashboard/orders"
                            className="profile-dropdown-item"
                            onClick={() => setProfileOpen(false)}
                          >
                            <Receipt size={17} /> Purchase history
                          </Link>
                          <Link
                            href="/dashboard?view=explore"
                            className="profile-dropdown-item"
                            onClick={() => setProfileOpen(false)}
                          >
                            <Books size={17} /> Explore courses
                          </Link>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      className="profile-dropdown-logout"
                      onClick={() => void logout()}
                    >
                      <SignOut size={17} /> Sign out
                    </button>
                  </div>
                )}
              </div>
            ) : null}
            {!isCheckout && navLinks.length > 0 && (
              <Dialog.Root
                open={open}
                onOpenChange={(nextOpen) => {
                  if (nextOpen) {
                    if (closeTimerRef.current) {
                      window.clearTimeout(closeTimerRef.current);
                      closeTimerRef.current = null;
                    }
                    if (menuButtonRef.current && typeof window !== "undefined") {
                      const rect = menuButtonRef.current.getBoundingClientRect();
                      const right = Math.max(
                        12,
                        Math.round(window.innerWidth - 12 - (rect.left + rect.width / 2)),
                      );
                      const top = Math.max(12, Math.round(rect.top + rect.height / 2 - 12));
                      setMenuOrigin({ right, top });
                    }
                    setMenuClosing(false);
                    setOpen(true);
                    return;
                  }
                  if (!open || menuClosing) return;
                  setMenuClosing(true);
                  closeTimerRef.current = window.setTimeout(() => {
                    setOpen(false);
                    setMenuClosing(false);
                    closeTimerRef.current = null;
                  }, 260);
                }}
              >
                <Dialog.Trigger asChild>
                  <button
                    ref={menuButtonRef}
                    className="icon-button mobile-menu-button"
                    aria-label="Open navigation"
                  >
                    <List size={23} />
                  </button>
                </Dialog.Trigger>
                <Dialog.Portal>
                  <Dialog.Overlay
                    className={`dialog-overlay mobile-menu-overlay ${menuClosing ? "is-closing" : ""}`}
                  />
                  <Dialog.Content
                    className={`mobile-menu ${menuClosing ? "is-closing" : ""}`}
                    style={
                      {
                        "--menu-origin-right": `${menuOrigin.right}px`,
                        "--menu-origin-top": `${menuOrigin.top}px`,
                      } as React.CSSProperties
                    }
                  >
                    <div className="menu-heading">
                      <Dialog.Title className="sr-only">Explore indianXtrade</Dialog.Title>
                      <Brand compact />
                      <Dialog.Close
                        className="icon-button mobile-menu-close"
                        aria-label="Close navigation"
                      >
                        <X size={19} />
                      </Dialog.Close>
                    </div>
                    <Dialog.Description className="sr-only">
                      Choose a page to visit.
                    </Dialog.Description>
                    <nav aria-label="Mobile navigation">
                      {navLinks.map((link) => (
                        <Dialog.Close key={link.href} asChild>
                          <Link
                            href={link.href}
                            aria-current={pathname === link.href ? "page" : undefined}
                          >
                            <span>{link.label}</span>
                            <ArrowUpRight size={18} />
                          </Link>
                        </Dialog.Close>
                      ))}
                    </nav>
                    <div className="mobile-menu-footer">
                      {!signedIn && (
                        <Dialog.Close asChild>
                          <Link href="/login" className="button button-primary mobile-menu-cta">
                            Sign in
                          </Link>
                        </Dialog.Close>
                      )}
                      <p className="mobile-menu-tagline">Learn the process. Respect the risk.</p>
                    </div>
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            )}
          </div>
        </div>
      </header>
    </>
  );
}
